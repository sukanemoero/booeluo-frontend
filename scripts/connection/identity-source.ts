import { spawnSync } from 'node:child_process';

export type KeyProvider = 'passphrase' | 'secret-service' | 'secret-file';
export type IdentitySource =
  | { kind: 'passphrase' | 'secret-file'; file: string }
  | { kind: 'secret-service'; locator: string };

/** Only non-secret attributes are passed as arguments. The native identity
 * travels via bounded pipes and the user's session Secret Service.
 * The session bus and the current user's keyring are trusted boundaries.
 */
function secretTool(args: string[], input?: Buffer): Buffer {
  const env: NodeJS.ProcessEnv = {};
  for (const key of ['PATH', 'HOME', 'LANG', 'LC_ALL', 'LC_CTYPE', 'DBUS_SESSION_BUS_ADDRESS', 'XDG_RUNTIME_DIR', 'DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY']) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  const result = spawnSync('secret-tool', args, {
    ...(input === undefined ? {} : { input }),
    stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    env, timeout: 120000, maxBuffer: 65536, windowsHide: true,
  });
  if (result.status !== 0 || !Buffer.isBuffer(result.stdout)) {
    if (Buffer.isBuffer(result.stdout)) result.stdout.fill(0);
    if (Buffer.isBuffer(result.stderr)) result.stderr.fill(0);
    throw new Error('Secret Service operation failed. Install libsecret, unlock the user keyring, and use the logged-in desktop session. No fallback key will be generated.');
  }
  if (Buffer.isBuffer(result.stderr)) result.stderr.fill(0);
  return result.stdout;
}
function attributes(id: string): string[] {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) throw new Error('Invalid keyring locator.');
  return ['application', 'booeluo-frontend', 'vault-key-id', id];
}
export function lookupKeyringIdentity(id: string): Buffer {
  return secretTool(['lookup', ...attributes(id)]);
}
/** Called only by explicit provisioning with a fresh random locator. Never
 * called to recover a missing identity during normal startup.
 */
export function storeNewKeyringIdentity(id: string, identity: Buffer): void {
  if (!identity.length || identity.length > 8191) throw new Error('Invalid native identity size.');
  const output = secretTool(['store', '--label=Booeluo frontend PQ vault identity (' + id + ')', ...attributes(id)], identity);
  output.fill(0);
}
