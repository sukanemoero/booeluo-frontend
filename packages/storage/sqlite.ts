import { DatabaseSync } from 'node:sqlite';
import { closeSync, lstatSync, openSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { MAX_CIPHERTEXT, type EncryptedRecord, type EncryptedStore } from './contract.ts';

function checkFile(file: string, create = false): void {
  try {
    const st = lstatSync(file);
    if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1 || st.uid !== process.getuid?.() || (st.mode & 0o077) !== 0 || realpathSync(file) !== file)
      throw new Error('SQLite vault files must be private regular files.');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    if (create) closeSync(openSync(file, 'wx', 0o600));
  }
}
function validate(record: EncryptedRecord): void {
  if (!Number.isSafeInteger(record.revision) || record.revision < 0 || record.ciphertext.length < 1 || record.ciphertext.length > MAX_CIPHERTEXT)
    throw new Error('Invalid encrypted record.');
}
/** SQLite rollback journal + exclusive locking mode. Hold the database
 * connection for the entire gateway session, not an open write transaction.
 * The OS releases its locks on process death. Never use on network storage.
 */
export function openSqliteStore(dir: string): EncryptedStore {
  const st = lstatSync(dir);
  if (!st.isDirectory() || st.uid !== process.getuid?.() || (st.mode & 0o077) !== 0 || realpathSync(dir) !== dir) throw new Error('Use a private canonical SQLite vault directory.');
  const file = path.join(dir, 'frontend.sqlite3');
  checkFile(file, true);
  for (const suffix of ['-journal', '-wal', '-shm']) checkFile(file + suffix);
  const db = new DatabaseSync(file);
  let closed = false;
  const close = () => { if (!closed) { closed = true; db.close(); } };
  try {
    db.exec('PRAGMA busy_timeout=0; PRAGMA trusted_schema=OFF; PRAGMA locking_mode=EXCLUSIVE; PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; BEGIN EXCLUSIVE;');
    const version = db.prepare('PRAGMA user_version').get()?.user_version;
    if (version === 0) {
      if (db.prepare("SELECT name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' LIMIT 1").get()) throw new Error('Unknown database schema.');
      db.exec('CREATE TABLE vault_record (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL CHECK(revision>=0), ciphertext BLOB NOT NULL CHECK(length(ciphertext) BETWEEN 1 AND 131072)) STRICT; PRAGMA user_version=1;');
    } else if (version !== 1) throw new Error('Unsupported vault schema version.');
    db.exec('COMMIT;');
    const read = (): EncryptedRecord | null => {
      const row = db.prepare('SELECT revision, ciphertext FROM vault_record WHERE id=1').get();
      if (!row) return null;
      if (typeof row.revision !== 'number' || !(row.ciphertext instanceof Uint8Array)) throw new Error('Invalid vault record.');
      const record = { revision: row.revision, ciphertext: Buffer.from(row.ciphertext) };
      validate(record);
      return record;
    };
    return {
      read,
      compareAndSwap(expected, next) {
        validate(next);
        if (expected && next.revision !== expected.revision + 1) throw new Error('Invalid vault revision transition.');
        db.exec('BEGIN IMMEDIATE;');
        try {
          const current = read();
          if (expected === null ? current !== null : !current || current.revision !== expected.revision || !current.ciphertext.equals(expected.ciphertext)) throw new Error('Vault revision conflict.');
          if (expected === null) db.prepare('INSERT INTO vault_record(id,revision,ciphertext) VALUES(1,?,?)').run(next.revision,next.ciphertext);
          else db.prepare('UPDATE vault_record SET revision=?,ciphertext=? WHERE id=1').run(next.revision,next.ciphertext);
          db.exec('COMMIT;');
        } catch (error) { try { db.exec('ROLLBACK;'); } catch { /* failed transaction is never retried */ } throw error; }
      },
      close,
    };
  } catch (error) { close(); throw error; }
}
