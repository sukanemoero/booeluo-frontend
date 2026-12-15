import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, fstatSync, fsyncSync, linkSync, lstatSync, openSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import type { Stats } from 'node:fs';
import path from 'node:path';
import { decodeVault, type VaultData } from './model.ts';

const maxCiphertext = 131072;
const supportedAge = new Set(['1.3.2', '1.4.0']);
type VaultPaths = { dir: string; file: string; identity: string; root: string };

function absent(file: string): boolean {
  try { lstatSync(file); return false; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true; throw error; }
}
function contains(root: string, file: string): boolean {
  const rel = path.relative(root, file);
  return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel));
}
function canonicalOutside(file: string, root: string): string {
  if (!path.isAbsolute(file) || file !== path.resolve(file) || file.length > 4096 || /[\u0000-\u001f\u007f]/.test(file) || contains(root, file) || realpathSync(file) !== file) throw new Error('Use canonical absolute paths outside the frontend checkout.');
  return file;
}
function privateMode(stat: Stats): boolean {
  return !stat.isSymbolicLink() && (stat.mode & 0o077) === 0 && typeof process.getuid === 'function' && stat.uid === process.getuid();
}
function protectedDir(dir: string, root: string): string {
  canonicalOutside(dir, root);
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || !privateMode(stat)) throw new Error('Vault directory must be an operator-owned private directory (0700).');
  return dir;
}
function protectedFile(file: string, root: string, max: number): string {
  canonicalOutside(file, root);
  const stat = lstatSync(file);
  if (!stat.isFile() || !privateMode(stat) || stat.nlink !== 1 || stat.size <= 0 || stat.size > max) throw new Error('Vault and identity files must be private, bounded, regular files (0600).');
  return file;
}
function age(tool: 'age' | 'age-keygen', args: string[], input?: Buffer, interactive = false, pq = false): Buffer {
  const env: NodeJS.ProcessEnv = {};
  for (const key of ['PATH', 'HOME', 'TERM', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TMPDIR']) if (process.env[key] !== undefined) env[key] = process.env[key];
  // age 1.4 also enforces PQ-only mode via this flag. In 1.3.2 the
  // explicit native PQ identity and single native PQ recipient below are
  // required; no legacy recipient or classic-key fallback is permitted.
  if (pq) env.AGE_PQC_REQUIRED = 'YES';
  const result = spawnSync(tool, args, {
    ...(input === undefined ? {} : { input }),
    stdio: [input !== undefined ? 'pipe' : interactive ? 'inherit' : 'ignore', 'pipe', interactive ? 'inherit' : 'pipe'],
    env, timeout: interactive ? 120000 : 15000, maxBuffer: 262144, windowsHide: true,
  });
  if (result.status !== 0 || !Buffer.isBuffer(result.stdout)) throw new Error('age operation failed; check the pinned tools, identity and passphrase.');
  return result.stdout;
}
function verifyTools(): void {
  const versions = (['age', 'age-keygen'] as const).map(tool => age(tool, ['--version']).toString('utf8').trim().replace(/^v/, ''));
  if (!versions[0] || !supportedAge.has(versions[0]) || versions[0] !== versions[1]) {
    throw new Error('Managed vault requires matching age and age-keygen versions 1.3.2 or 1.4.0 from a trusted installation.');
  }
}
/** Explicit shell-only selection. Offline callers must not resolve these paths. */
export function resolveVaultPaths(root: string, env: NodeJS.ProcessEnv = process.env): VaultPaths | null {
  const dir = env.BOOELUO_WEB_VAULT_DIR;
  const identity = env.BOOELUO_WEB_VAULT_IDENTITY_FILE;
  if (dir === undefined && identity === undefined) return null;
  if (!dir || !identity || process.platform === 'win32') throw new Error('Managed vault requires both private paths on a POSIX host.');
  const canonicalRoot = realpathSync(root);
  protectedDir(dir, canonicalRoot);
  protectedFile(identity, canonicalRoot, 65536);
  if (contains(dir, identity)) throw new Error('Keep the encrypted identity outside the vault directory.');
  const file = path.join(dir, 'credentials.age');
  if (!absent(file)) protectedFile(file, canonicalRoot, maxCiphertext);
  verifyTools();
  return { dir, file, identity, root: canonicalRoot };
}
function digest(bytes: Buffer): string { return createHash('sha256').update(bytes).digest('hex'); }
function syncDir(dir: string): void { const fd = openSync(dir, 'r'); try { fsyncSync(fd); } finally { closeSync(fd); } }
/** Write ciphertext only. Existing destinations are never overwritten by create-only operations. */
function atomicCiphertext(file: string, bytes: Buffer, createOnly: boolean): void {
  const dir = path.dirname(file);
  const tmp = path.join(dir, '.vault-' + randomUUID() + '.tmp');
  const fd = openSync(tmp, 'wx', 0o600);
  try {
    try { writeFileSync(fd, bytes); fsyncSync(fd); } finally { closeSync(fd); }
    if (createOnly) { linkSync(tmp, file); unlinkSync(tmp); }
    else renameSync(tmp, file);
    syncDir(dir);
  } finally {
    if (!absent(tmp)) unlinkSync(tmp);
  }
}
/** Recovery is an explicit maintenance operation, never a startup fallback.
 * Stop all frontend and maintenance processes using this directory first.
 * A live PID, a reused PID, unreadable metadata or an unexpected file fails closed.
 */
export function recoverWriterLock(paths: VaultPaths): boolean {
  protectedDir(paths.dir, paths.root);
  const lock = path.join(paths.dir, '.writer.lock');
  if (absent(lock)) return false;
  protectedFile(lock, paths.root, 32);
  const original = lstatSync(lock);
  const raw = readFileSync(lock, 'utf8');
  if (!/^[1-9][0-9]{0,9}\n$/.test(raw)) throw new Error('Writer lock has invalid PID metadata; inspect it manually while all vault users are stopped.');
  const pid = Number(raw.trim());
  if (pid <= 1 || pid > 2147483647) throw new Error('Writer lock has an invalid PID.');
  try {
    process.kill(pid, 0);
    throw new Error('Writer PID is still present; stop the process or investigate PID reuse before recovery.');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
  }
  const current = lstatSync(lock);
  if (original.ino !== current.ino || original.dev !== current.dev || raw !== readFileSync(lock, 'utf8')) throw new Error('Writer lock changed during inspection; do not retry while another vault user is running.');
  unlinkSync(lock);
  syncDir(paths.dir);
  return true;
}
function acquire(paths: VaultPaths): () => void {
  const lock = path.join(paths.dir, '.writer.lock');
  let fd: number;
  try { fd = openSync(lock, 'wx', 0o600); }
  catch { throw new Error('Vault is already locked by a process or an interrupted writer; inspect it before recovery.'); }
  try { writeFileSync(fd, String(process.pid) + '\n'); fsyncSync(fd); }
  catch (error) { closeSync(fd); unlinkSync(lock); throw error; }
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    process.removeListener('exit', close);
    try {
      const original = fstatSync(fd);
      const current = lstatSync(lock);
      if (original.ino === current.ino && original.dev === current.dev) unlinkSync(lock);
    } catch { /* Never remove an unrelated lock. */ }
    finally { closeSync(fd); }
  };
  process.once('exit', close);
  return close;
}
export interface VaultStore {
  save(data: VaultData): void;
  backup(destination: string): void;
  close(): void;
}
/** The only decrypt operation occurs during an explicit terminal launch.
 * The passphrase is entered into age, never accepted by HTTP or persisted.
 * Native PQ identity is used once; the running store retains only the recipient.
 */
export function openVault(paths: VaultPaths, restoreSource?: string): { store: VaultStore; initial: VaultData | null } {
  // An interrupted terminal prompt must not leave a writer lock behind.
  // Check an existing lock before prompting; acquire atomically only after
  // successful identity decryption and validation, before reading the vault.
  if (!absent(path.join(paths.dir, '.writer.lock'))) throw new Error('Vault is already locked. Stop other vault users and inspect the lock; use vault:maintenance recover-lock only for a dead writer.');
  let release: (() => void) | undefined;
  let identity: Buffer | undefined;
  try {
    if (!process.stdin.isTTY) throw new Error('Unlock the age identity from an interactive trusted terminal.');
    identity = age('age', ['-d', protectedFile(paths.identity, paths.root, 65536)], undefined, true);
    const lines = identity.toString('utf8').split(/\r?\n/).filter(line => line.trim() && !line.startsWith('#'));
    if (lines.length !== 1 || !/^AGE-SECRET-KEY-PQ-1[0-9A-Z]+$/.test(lines[0] ?? '')) throw new Error('A single native PQ identity is required.');
    const recipient = age('age-keygen', ['-y'], identity).toString('utf8').trim();
    if (!/^age1pq1[0-9a-z]+$/.test(recipient)) throw new Error('Invalid native PQ recipient.');
    const close = acquire(paths);
    release = close;
    const existing = !absent(paths.file);
    if (restoreSource !== undefined && existing) throw new Error('Restore requires a fresh vault directory; existing vault is not overwritten.');
    let expected: string | null = null;
    let initial: VaultData | null = null;
    const source = restoreSource ?? (existing ? paths.file : undefined);
    if (source !== undefined) {
      const safe = protectedFile(source, paths.root, maxCiphertext);
      const ciphertext = readFileSync(safe);
      if (existing) expected = digest(ciphertext);
      const plaintext = age('age', ['-d', '-i', '-', safe], identity, false, true);
      try { initial = decodeVault(plaintext); } finally { plaintext.fill(0); }
    }
    function checkDisk(): void {
      protectedDir(paths.dir, paths.root);
      if (expected === null ? !absent(paths.file) : absent(paths.file) || digest(readFileSync(protectedFile(paths.file, paths.root, maxCiphertext))) !== expected) throw new Error('Vault changed outside this writer. Restart and inspect; do not retry blindly.');
    }
    const store: VaultStore = {
      save(data) {
        checkDisk();
        const plaintext = Buffer.from(JSON.stringify(data), 'utf8');
        try {
          decodeVault(plaintext);
          const encrypted = age('age', ['-r', recipient], plaintext, false, true);
          if (encrypted.byteLength > maxCiphertext) throw new Error('Vault ciphertext exceeds the limit.');
          atomicCiphertext(paths.file, encrypted, expected === null);
          expected = digest(encrypted);
        } finally { plaintext.fill(0); }
      },
      backup(destination) {
        checkDisk();
        if (expected === null || !path.isAbsolute(destination) || path.resolve(destination) !== destination || contains(paths.root, destination) || contains(paths.dir, destination) || !absent(destination)) throw new Error('Choose a new absolute backup file outside the checkout and vault.');
        protectedDir(path.dirname(destination), paths.root);
        const encrypted = readFileSync(protectedFile(paths.file, paths.root, maxCiphertext));
        atomicCiphertext(destination, encrypted, true);
      },
      close,
    };
    return { store, initial };
  } catch {
    release?.();
    throw new Error('Managed vault unlock failed. Check the private paths, age version, passphrase, terminal and writer lock; no replacement was created.');
  } finally { identity?.fill(0); }
}
