import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, fstatSync, fsyncSync, linkSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import type { Stats } from 'node:fs';
import path from 'node:path';
import { decodeVault, type VaultData } from './model.ts';
import { lookupKeyringIdentity, storeNewKeyringIdentity, type IdentitySource } from './identity-source.ts';

const maxCiphertext = 131072;
const supportedAge = new Set(['1.3.2', '1.4.0']);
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
/** Recovery is an explicit maintenance operation, never a startup fallback.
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
function acquire(paths: VaultPaths): () => void {
  protectedDir(paths.dir, paths.root, true);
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
/** Validate exactly one native hybrid key. The compact canonical identity is
 * passed only to the age subprocess or Secret Service, never printed.
 */
function nativeIdentity(raw: Buffer): { identity: Buffer; recipient: string } {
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
  const close = acquire(paths);
  let raw: Buffer | undefined;
  let identity: Buffer | undefined;
  let stored: Buffer | undefined;
  try {
    if (!absent(paths.file) || !absent(locator)) throw new Error('Keyring setup requires a fresh vault directory without credentials.age or keyring.json. Use rotation to preserve an existing vault.');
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
  } finally { raw?.fill(0); identity?.fill(0); stored?.fill(0); close(); }
}
/** An independently passphrase-encrypted copy of the identity for recovery.
 * Export never writes a raw private key or prints it to the terminal.
 */
export function exportRecoveryIdentity(paths: VaultPaths, destination: string): void {
  if (!process.stdin.isTTY) throw new Error('Export requires an interactive trusted terminal to choose a backup passphrase.');
  if (!path.isAbsolute(destination) || destination !== path.resolve(destination) || contains(paths.root, destination) || contains(paths.dir, destination) || !absent(destination)) throw new Error('Choose a new absolute recovery identity file outside the checkout and vault.');
  protectedDir(path.dirname(destination), paths.root);
  const selected = readIdentity(paths);
  let close: (() => void) | undefined;
  try {
    close = acquire(paths);
    if (!absent(paths.file)) {
      const plaintext = age('age', ['-d', '-i', '-', protectedFile(paths.file, paths.root, maxCiphertext, true)], selected.identity, false, true);
      try { decodeVault(plaintext); } finally { plaintext.fill(0); }
    }
    const encrypted = age('age', ['-p'], selected.identity, true);
    if (!encrypted.length || encrypted.length > 65536) throw new Error('Invalid encrypted recovery identity.');
    atomicPrivateFile(destination, encrypted, true);
  } finally { selected.identity.fill(0); close?.(); }
}
export interface VaultStore {
  save(data: VaultData): void;
  backup(destination: string): void;
  close(): void;
}
/** Obtain the selected key only at explicit launch or maintenance. No key
 * or passphrase is accepted over HTTP. Retain only the public recipient.
 */
type OpenVaultStore = VaultStore & { copyToRepository(): void };
export function openVault(paths: VaultPaths, restoreSource?: string): { store: OpenVaultStore; initial: VaultData | null } {
  // An interrupted terminal prompt must not leave a writer lock behind.
  // Check an existing lock before prompting; acquire atomically only after
  // successful identity decryption and validation, before reading the vault.
  if (!absent(path.join(paths.dir, '.writer.lock'))) throw new Error('Vault is already locked. Stop other vault users and inspect the lock; use vault:maintenance recover-lock only for a dead writer.');
  let release: (() => void) | undefined;
  let identity: Buffer | undefined;
  try {
    const selected = readIdentity(paths);
    identity = selected.identity;
    const recipient = selected.recipient;
    const close = acquire(paths);
    release = close;
    const existing = !absent(paths.file);
    if (restoreSource !== undefined && existing) throw new Error('Restore requires a fresh vault directory; existing vault is not overwritten.');
    let expected: string | null = null;
    let initial: VaultData | null = null;
    const source = restoreSource ?? (existing ? paths.file : undefined);
    if (source !== undefined) {
      const safe = protectedFile(source, paths.root, maxCiphertext, restoreSource === undefined && source === paths.file);
      const ciphertext = readFileSync(safe);
      if (existing) expected = digest(ciphertext);
      const plaintext = age('age', ['-d', '-i', '-', safe], identity, false, true);
      try { initial = decodeVault(plaintext); } finally { plaintext.fill(0); }
    }
    function checkDisk(): void {
      protectedDir(paths.dir, paths.root, true);
      if (expected === null ? !absent(paths.file) : absent(paths.file) || digest(readFileSync(protectedFile(paths.file, paths.root, maxCiphertext, true))) !== expected) throw new Error('Vault changed outside this writer. Restart and inspect; do not retry blindly.');
    }
    const store: OpenVaultStore = {
      save(data) {
        checkDisk();
        const plaintext = Buffer.from(JSON.stringify(data), 'utf8');
        try {
          decodeVault(plaintext);
          const encrypted = age('age', ['-r', recipient], plaintext, false, true);
          if (encrypted.byteLength > maxCiphertext) throw new Error('Vault ciphertext exceeds the limit.');
          atomicPrivateFile(paths.file, encrypted, expected === null);
          expected = digest(encrypted);
        } finally { plaintext.fill(0); }
      },
      backup(destination) {
        checkDisk();
        if (expected === null || !path.isAbsolute(destination) || path.resolve(destination) !== destination || contains(paths.root, destination) || contains(paths.dir, destination) || !absent(destination)) throw new Error('Choose a new absolute backup file outside the checkout and vault.');
        protectedDir(path.dirname(destination), paths.root);
        const encrypted = readFileSync(protectedFile(paths.file, paths.root, maxCiphertext, true));
        atomicPrivateFile(destination, encrypted, true);
      },
      copyToRepository() {
        checkDisk();
        if (expected === null) throw new Error('No existing vault ciphertext to copy.');
        const target = repositoryVaultDir(paths.root);
        if (paths.dir === target || !absent(target)) throw new Error('Repository .vault must not exist. Existing data is never replaced.');
        // Preserve the original identity and copy only validated ciphertext
        // and locator metadata. Never copy an identity or a writer lock.
        const ciphertext = readFileSync(protectedFile(paths.file, paths.root, maxCiphertext, true));
        if (digest(ciphertext) !== expected) throw new Error('Source vault changed during copy.');
        const locator = paths.source.kind === 'secret-service' ? readLocator(paths.source.locator, paths.root) : null;
        if (locator && locator.recipientHash !== digest(Buffer.from(recipient, 'utf8'))) throw new Error('Source keyring locator changed during copy.');
        mkdirSync(target, { mode: 0o700 });
        protectedDir(target, paths.root, true);
        atomicPrivateFile(path.join(target, 'credentials.age'), ciphertext, true);
        if (locator) atomicPrivateFile(path.join(target, 'keyring.json'), Buffer.from(JSON.stringify(locator) + '\n', 'utf8'), true);
        syncDir(paths.root);
      },
      close,
    };
    return { store, initial };
  } catch {
    release?.();
    throw new Error('Managed vault unlock failed. Check the selected key provider (passphrase, Secret Service or secret file), private paths, age version and writer lock; no replacement was created.');
  } finally { identity?.fill(0); }
}
