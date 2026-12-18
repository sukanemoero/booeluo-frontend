import { age, ageCipher, verifyTools } from '../../packages/crypto/age.ts';
import { openSqliteStore } from '../../packages/storage/sqlite.ts';
import type { EncryptedRecord, EncryptedStore } from '../../packages/storage/contract.ts';
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, fsyncSync, linkSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import type { Stats } from 'node:fs';
import path from 'node:path';
import { decodeVault, type VaultData } from './model.ts';
import { lookupKeyringIdentity, storeNewKeyringIdentity, type IdentitySource } from './identity-source.ts';

const maxCiphertext = 131072;
type VaultPaths = { dir: string; file: string; source: IdentitySource; root: string };

function absent(file: string): boolean {
  try { lstatSync(file); return false; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true; throw error; }
}
function contains(root: string, file: string): boolean {
  const rel = path.relative(root, file);
  return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel));
}
function repositoryVaultDir(root: string): string { return path.join(root, '.vault'); }
function canonicalOutside(file: string, root: string, allowRepositoryVault = false): string {
  if (!path.isAbsolute(file) || file !== path.resolve(file) || file.length > 4096 || /[\u0000-\u001f\u007f]/.test(file) || (contains(root, file) && !allowRepositoryVault) || realpathSync(file) !== file) throw new Error('Use canonical absolute paths; only the designated repository vault may reside inside the checkout.');
  return file;
}
function privateMode(stat: Stats): boolean {
  return !stat.isSymbolicLink() && (stat.mode & 0o077) === 0 && typeof process.getuid === 'function' && stat.uid === process.getuid();
}
function protectedDir(dir: string, root: string, vault = false): string {
  canonicalOutside(dir, root, vault && dir === repositoryVaultDir(root));
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || !privateMode(stat)) throw new Error('Vault directory must be an operator-owned private directory (0700).');
  return dir;
}
function protectedFile(file: string, root: string, max: number, vault = false): string {
  const local = vault && path.dirname(file) === repositoryVaultDir(root) && ['credentials.age', 'keyring.json', '.writer.lock'].includes(path.basename(file));
  canonicalOutside(file, root, local);
  const stat = lstatSync(file);
  if (!stat.isFile() || !privateMode(stat) || stat.nlink !== 1 || stat.size <= 0 || stat.size > max) throw new Error('Vault and identity files must be private, bounded, regular files (0600).');
  return file;
}
type KeyringLocator = { version: 1; id: string; recipientHash: string };
function readLocator(file: string, root: string): KeyringLocator {
  const value: unknown = JSON.parse(readFileSync(protectedFile(file, root, 1024, true), 'utf8'));
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid keyring locator.');
  const r = value as Record<string, unknown>;
  if (Object.keys(r).length !== 3 || r.version !== 1 || typeof r.id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(r.id) || typeof r.recipientHash !== 'string' || !/^[0-9a-f]{64}$/.test(r.recipientHash)) throw new Error('Invalid keyring locator.');
  return { version: 1, id: r.id, recipientHash: r.recipientHash };
}
/** Explicit shell-only selection. Offline callers must not resolve these paths.
 * A configuration check validates paths and metadata, not the desktop keyring.
 */
export function resolveVaultPaths(root: string, env: NodeJS.ProcessEnv = process.env, allowUnprovisioned = false): VaultPaths | null {
  const override = env.BOOELUO_WEB_VAULT_DIR;
  const identity = env.BOOELUO_WEB_VAULT_IDENTITY_FILE;
  const mode = env.BOOELUO_WEB_VAULT_KEY_PROVIDER;
  // Merely having a local vault never opts a legacy/offline launch into it.
  if (override === undefined && identity === undefined && mode === undefined) return null;
  if (process.platform === 'win32' || override === '') throw new Error('Managed vault requires a private directory on a POSIX host.');
  const canonicalRoot = realpathSync(root);
  const dir = override ?? repositoryVaultDir(canonicalRoot);
  protectedDir(dir, canonicalRoot, true);
  const file = path.join(dir, 'credentials.age');
  if (!absent(file)) protectedFile(file, canonicalRoot, maxCiphertext, true);
  const provider = mode ?? 'passphrase';
  let source: IdentitySource;
  if (provider === 'secret-service') {
    if (identity !== undefined) throw new Error('Unset BOOELUO_WEB_VAULT_IDENTITY_FILE when using Secret Service.');
    const locator = path.join(dir, 'keyring.json');
    if (!allowUnprovisioned || !absent(locator)) readLocator(locator, canonicalRoot);
    source = { kind: provider, locator };
  } else if (provider === 'passphrase' || provider === 'secret-file') {
    if (!identity) throw new Error('Select BOOELUO_WEB_VAULT_IDENTITY_FILE for the chosen key provider.');
    protectedFile(identity, canonicalRoot, 65536);
    if (contains(dir, identity)) throw new Error('Keep the identity file outside the vault directory.');
    source = { kind: provider, file: identity };
  } else throw new Error('Unknown vault key provider; use passphrase, secret-service or secret-file.');
  verifyTools();
  return { dir, file, source, root: canonicalRoot };
}
function digest(bytes: Buffer): string { return createHash('sha256').update(bytes).digest('hex'); }
function syncDir(dir: string): void { const fd = openSync(dir, 'r'); try { fsyncSync(fd); } finally { closeSync(fd); } }
/** Write ciphertext or non-secret metadata only. Create-only never overwrites. */
function atomicPrivateFile(file: string, bytes: Buffer, createOnly: boolean): void {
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
/** Legacy PID-lock recovery is only for migration, never a startup fallback.
 * Stop all frontend and maintenance processes using this directory first.
 * A live PID, a reused PID, unreadable metadata or an unexpected file fails closed.
 */
export function recoverWriterLock(paths: VaultPaths): boolean {
  protectedDir(paths.dir, paths.root, true);
  const lock = path.join(paths.dir, '.writer.lock');
  if (absent(lock)) return false;
  protectedFile(lock, paths.root, 32, true);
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
/** Validate exactly one native hybrid key. The compact canonical identity is
 * passed only to the age subprocess or Secret Service, never printed.
 */
export function nativeIdentity(raw: Buffer): { identity: Buffer; recipient: string } {
  if (!raw.length || raw.length > 65536) throw new Error('Invalid native identity size.');
  const lines = new TextDecoder('utf-8', { fatal: true }).decode(raw).split(/\r?\n/).filter(line => line.trim() && !line.startsWith('#'));
  if (lines.length !== 1 || !/^AGE-SECRET-KEY-PQ-1[0-9A-Z]+$/.test(lines[0] ?? '')) throw new Error('A single native PQ identity is required.');
  const identity = Buffer.from(lines[0] + '\n', 'utf8');
  try {
    const recipient = age('age-keygen', ['-y'], identity).toString('utf8').trim();
    if (!/^age1pq1[0-9a-z]+$/.test(recipient)) throw new Error('Invalid native PQ recipient.');
    return { identity, recipient };
  } catch (error) { identity.fill(0); throw error; }
}
function readIdentity(paths: VaultPaths): { identity: Buffer; recipient: string } {
  const source = paths.source;
  let raw: Buffer;
  let expected: string | null = null;
  if (source.kind === 'secret-service') {
    const locator = readLocator(source.locator, paths.root);
    raw = lookupKeyringIdentity(locator.id);
    expected = locator.recipientHash;
  } else if (source.kind === 'secret-file') {
    raw = readFileSync(protectedFile(source.file, paths.root, 65536));
  } else {
    if (!process.stdin.isTTY) throw new Error('Unlock the age identity from an interactive trusted terminal.');
    raw = age('age', ['-d', protectedFile(source.file, paths.root, 65536)], undefined, true);
  }
  try {
    const result = nativeIdentity(raw);
    if (expected !== null && digest(Buffer.from(result.recipient, 'utf8')) !== expected) {
      result.identity.fill(0);
      throw new Error('Keyring identity does not match the vault locator.');
    }
    return result;
  } finally { raw.fill(0); }
}
/** Provision a fresh keyring-backed vault only through an explicit local
 * maintenance command. An existing ciphertext or locator is never replaced.
 */
export function initializeKeyring(paths: VaultPaths): void {
  if (paths.source.kind !== 'secret-service') throw new Error('Select BOOELUO_WEB_VAULT_KEY_PROVIDER=secret-service before provisioning.');
  const locator = paths.source.locator;
  const storage = openSqliteStore(paths.dir);
  let raw: Buffer | undefined;
  let identity: Buffer | undefined;
  let stored: Buffer | undefined;
  try {
    if (storage.read() || !absent(paths.file) || !absent(locator)) throw new Error('Keyring setup requires a fresh vault directory without credentials.age or keyring.json. Use rotation to preserve an existing vault.');
    raw = age('age-keygen', ['-pq']);
    const generated = nativeIdentity(raw);
    identity = generated.identity;
    const id = randomUUID();
    const metadata: KeyringLocator = { version: 1, id, recipientHash: digest(Buffer.from(generated.recipient, 'utf8')) };
    // Each provisioning uses a new unpredictable item locator, not a
    // common attribute that could replace another vault's identity.
    storeNewKeyringIdentity(id, identity);
    stored = lookupKeyringIdentity(id);
    const verified = nativeIdentity(stored);
    try {
      if (!verified.identity.equals(identity) || verified.recipient !== generated.recipient) throw new Error('Secret Service readback did not match the new identity.');
    } finally { verified.identity.fill(0); }
    atomicPrivateFile(locator, Buffer.from(JSON.stringify(metadata) + '\n', 'utf8'), true);
  } finally { raw?.fill(0); identity?.fill(0); stored?.fill(0); storage.close(); }
}
/** An independently passphrase-encrypted copy of the identity for recovery.
 * Export never writes a raw private key or prints it to the terminal.
 */
export function exportRecoveryIdentity(paths: VaultPaths, destination: string): void {
  if (!process.stdin.isTTY) throw new Error('Export requires an interactive trusted terminal to choose a backup passphrase.');
  if (!path.isAbsolute(destination) || destination !== path.resolve(destination) || contains(paths.root, destination) || contains(paths.dir, destination) || !absent(destination)) throw new Error('Choose a new absolute recovery identity file outside the checkout and vault.');
  protectedDir(path.dirname(destination), paths.root);
  const selected = readIdentity(paths);
  let storage: EncryptedStore | undefined;
  try {
    storage = openSqliteStore(paths.dir);
    const record = storage.read();
    if (record) {
      const plaintext = ageCipher(paths.dir).open(record.ciphertext, selected.identity);
      try { if (decodeVault(plaintext).revision !== record.revision) throw new Error('Vault revision mismatch.'); } finally { plaintext.fill(0); }
    } else if (!absent(paths.file)) throw new Error('Migrate the legacy vault before exporting.');
    const encrypted = age('age', ['-p'], selected.identity, true);
    if (!encrypted.length || encrypted.length > 65536) throw new Error('Invalid encrypted recovery identity.');
    atomicPrivateFile(destination, encrypted, true);
  } finally { selected.identity.fill(0); storage?.close(); }
}
export type { VaultStore } from './vault-store.ts';
import type { VaultStore } from './vault-store.ts';
type OpenVaultStore = VaultStore & { copyToRepository(): void };
/** SQLite owns the session; age owns encryption. The legacy file is never
 * deleted, and is imported only by the explicit migration command. */
export function openVault(paths: VaultPaths, restoreSource?: string, migrateLegacy = false): { store: OpenVaultStore; initial: VaultData | null } {
  let storage: EncryptedStore | undefined;
  let identity: Buffer | undefined;
  try {
    const selected = readIdentity(paths);
    identity = selected.identity;
    const recipient = selected.recipient;
    const cipher = ageCipher(paths.dir);
    const db = openSqliteStore(paths.dir);
    storage = db;
    let expected = db.read();
    let initial: VaultData | null = null;
    const legacy = !absent(paths.file);
    if (restoreSource !== undefined && (expected || legacy)) throw new Error('Restore requires a fresh vault.');
    if (!expected && legacy && !migrateLegacy) throw new Error('Legacy vault found; run vault:maintenance migrate-sqlite first.');
    if (!expected && legacy && !absent(path.join(paths.dir, '.writer.lock'))) throw new Error('Stop old vault users and recover the legacy writer lock before migration.');
    const source = restoreSource ?? (!expected && legacy ? paths.file : undefined);
    const encrypted = expected?.ciphertext ?? (source ? readFileSync(protectedFile(source, paths.root, maxCiphertext, source === paths.file)) : null);
    if (encrypted) {
      const plaintext = cipher.open(encrypted, identity);
      try { initial = decodeVault(plaintext); } finally { plaintext.fill(0); }
      if (expected && initial.revision !== expected.revision) throw new Error('Vault revision mismatch.');
      if (!expected && legacy) {
        expected = { revision: initial.revision, ciphertext: encrypted };
        db.compareAndSwap(null, expected);
      }
    }
    const current = (): EncryptedRecord => {
      const record = db.read();
      if (!record || !expected || record.revision !== expected.revision || !record.ciphertext.equals(expected.ciphertext)) throw new Error('Vault changed outside this session.');
      return record;
    };
    const store: OpenVaultStore = {
      save(data) {
        const plaintext = Buffer.from(JSON.stringify(data), 'utf8');
        try {
          decodeVault(plaintext);
          const next = { revision: data.revision, ciphertext: cipher.seal(plaintext, recipient) };
          db.compareAndSwap(expected, next);
          expected = next;
        } finally { plaintext.fill(0); }
      },
      backup(destination) {
        if (!path.isAbsolute(destination) || path.resolve(destination) !== destination || contains(paths.root, destination) || contains(paths.dir, destination) || !absent(destination)) throw new Error('Choose a new absolute backup file outside the checkout and vault.');
        protectedDir(path.dirname(destination), paths.root);
        atomicPrivateFile(destination, current().ciphertext, true);
      },
      copyToRepository() {
        const record = current();
        const target = repositoryVaultDir(paths.root);
        if (paths.dir === target || !absent(target)) throw new Error('Repository .vault must not exist.');
        const locator = paths.source.kind === 'secret-service' ? readLocator(paths.source.locator, paths.root) : null;
        if (locator && locator.recipientHash !== digest(Buffer.from(recipient, 'utf8'))) throw new Error('Source keyring locator changed.');
        mkdirSync(target, { mode: 0o700 });
        const destination = openSqliteStore(target);
        try {
          if (locator) atomicPrivateFile(path.join(target, 'keyring.json'), Buffer.from(JSON.stringify(locator) + '\n'), true);
          destination.compareAndSwap(null, record);
        } finally { destination.close(); }
        syncDir(paths.root);
      },
      close: db.close,
    };
    return { store, initial };
  } catch (error) {
    storage?.close();
    // Do not expose subprocess output or secret data.
    if (error instanceof Error && /^(Legacy vault found|Stop old vault users)/.test(error.message)) throw error;
    throw new Error('Managed SQLite vault unlock failed. Check the selected identity, private paths, and whether another gateway holds the database. No replacement key was created.');
  } finally { identity?.fill(0); }
}
