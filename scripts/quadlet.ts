import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export type QuadletRenderOptions = Readonly<{
  image: string;
  network: string;
  envFile: string;
  socketDir: string;
  tlsDir: string;
  secretsDir: string;
  /** Set only for the standalone HTTPS listener; socket mode publishes no TCP port. */
  httpsPort?: number | null;
}>;

const safePathRe = /^\/[A-Za-z0-9._/@+-]+$/;
const safeImageRe = /^[a-z0-9][a-z0-9._:/@-]{2,255}$/;
const safeNetworkRe = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}(?:\.network)?$/;

export function validateQuadletOptions(options: QuadletRenderOptions): QuadletRenderOptions {
  if (!safeImageRe.test(options.image)) throw new Error('Invalid Quadlet container image reference.');
  if (!safeNetworkRe.test(options.network) || options.network === 'host') {
    throw new Error('Invalid Quadlet network name; host networking is prohibited.');
  }
  for (const [label, value] of [['envFile', options.envFile], ['socketDir', options.socketDir], ['tlsDir', options.tlsDir], ['secretsDir', options.secretsDir]] as const) {
    if (!safePathRe.test(value) || value.includes('..')) throw new Error(`Invalid absolute path for ${label}.`);
  }
  const port = options.httpsPort ?? null;
  if (port !== null && (!Number.isInteger(port) || port < 1024 || port > 65535)) throw new Error('Invalid Quadlet HTTPS port; use 1024..65535.');
  return options;
}

/** Derive the published port from the same env file the container receives.
 * A loopback bind inside the container cannot be reached through a published port. */
export function readQuadletHttpsPort(source: string): number | null {
  const values = new Map<string, string>();
  for (const line of source.split(/\r?\n/)) {
    const match = /^\s*(BOOELUO_BFF_LISTEN_(?:MODE|HOST|PORT))=(.*)$/.exec(line);
    if (match?.[1] && match[2] !== undefined) values.set(match[1], match[2].trim());
  }
  const mode = values.get('BOOELUO_BFF_LISTEN_MODE') || 'socket';
  if (mode === 'socket') return null;
  if (mode !== 'https') throw new Error('BOOELUO_BFF_LISTEN_MODE must be socket or https.');
  if ((values.get('BOOELUO_BFF_LISTEN_HOST') || '0.0.0.0') !== '0.0.0.0') {
    throw new Error('Set BOOELUO_BFF_LISTEN_HOST=0.0.0.0 for the Quadlet HTTPS listener; the host port is published on 127.0.0.1 only.');
  }
  const port = values.get('BOOELUO_BFF_LISTEN_PORT') || '18446';
  if (!/^[1-9][0-9]{3,4}$/.test(port)) throw new Error('Invalid Quadlet HTTPS port; use 1024..65535.');
  return Number(port);
}

export function renderQuadletUnit(options: QuadletRenderOptions, root = ROOT): string {
  const valid = validateQuadletOptions(options);
  const template = readFileSync(path.join(root, 'deploy/quadlet/booeluo-frontend.container.template'), 'utf8');
  return template
    .replaceAll('{{IMAGE}}', valid.image)
    .replaceAll('{{NETWORK}}', valid.network)
    .replace('{{PUBLISH_PORT}}\n', valid.httpsPort ? `PublishPort=127.0.0.1:${valid.httpsPort}:${valid.httpsPort}\n` : '')
    .replaceAll('{{ENV_FILE}}', valid.envFile)
    .replaceAll('{{SOCKET_DIR}}', valid.socketDir)
    .replaceAll('{{TLS_DIR}}', valid.tlsDir)
    .replaceAll('{{SECRETS_DIR}}', valid.secretsDir);
}

export function renderQuadletNetwork(networkName: string, root = ROOT): string {
  if (!safeNetworkRe.test(networkName) || networkName === 'host' || networkName.endsWith('.network')) {
    throw new Error('Invalid Quadlet network name.');
  }
  const template = readFileSync(path.join(root, 'deploy/quadlet/booeluo-frontend.network.template'), 'utf8');
  return template.replaceAll('{{NETWORK_NAME}}', networkName);
}

export function defaultQuadletOptions(env: NodeJS.ProcessEnv = process.env): QuadletRenderOptions {
  const home = env.HOME || '/tmp';
  const runtimeDir = env.XDG_RUNTIME_DIR || path.join('/tmp', 'booeluo-runtime');
  return {
    image: env.BOOELUO_FRONTEND_IMAGE || 'localhost/booeluo/frontend:four-service-mesh',
    network: env.BOOELUO_QUADLET_NETWORK || 'booeluo-frontend.network',
    envFile: env.BOOELUO_FRONTEND_ENV_FILE || path.join(home, '.config/booeluo/frontend.env'),
    socketDir: env.BOOELUO_GATEWAY_SOCKET_DIR || path.join(runtimeDir, 'booeluo-gateway'),
    tlsDir: env.BOOELUO_TLS_DIR || path.join(home, '.config/booeluo/tls'),
    secretsDir: env.BOOELUO_SECRETS_DIR || path.join(home, '.config/booeluo/secrets'),
  };
}

function describeListener(options: QuadletRenderOptions): string {
  return options.httpsPort ? 'https listener on 127.0.0.1:' + options.httpsPort : 'socket listener, no published port';
}

function run(cmd: string, args: readonly string[]): void {
  const result = spawnSync(cmd, args, { stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function main(): void {
  const [action = 'help', ...rest] = process.argv.slice(2);
  const defaults = defaultQuadletOptions();
  const opts: QuadletRenderOptions = (action === 'render' || action === 'check') && existsSync(defaults.envFile)
    ? { ...defaults, httpsPort: readQuadletHttpsPort(readFileSync(defaults.envFile, 'utf8')) }
    : defaults;
  const outDir = rest[0] || process.env.BOOELUO_QUADLET_OUT_DIR || path.join(process.env.HOME || '/tmp', '.config/containers/systemd');
  if (action === 'render') {
    mkdirSync(outDir, { recursive: true, mode: 0o700 });
    const unit = renderQuadletUnit(opts);
    writeFileSync(path.join(outDir, 'booeluo-frontend.container'), unit, { mode: 0o600 });
    if (opts.network === 'booeluo-frontend.network') {
      writeFileSync(path.join(outDir, 'booeluo-frontend.network'), renderQuadletNetwork('booeluo-frontend'), { mode: 0o600 });
    }
    console.log('Rendered Rootless Podman Quadlet unit(s) to ' + outDir + ' (' + describeListener(opts) + ').');
    return;
  }
  if (action === 'check') {
    const unit = renderQuadletUnit(opts);
    if (unit.includes('Network=host') || unit.includes('docker.sock') || unit.includes('podman.sock')) {
      throw new Error('Quadlet security invariant failed.');
    }
    console.log('Quadlet configuration valid (image=' + opts.image + ', network=' + opts.network + ', ' + describeListener(opts) + ').');
    return;
  }
  if (action === 'build') {
    run('podman', ['build', '-f', 'deploy/frontend/Containerfile', '-t', opts.image, '.']);
    return;
  }
  if (action === 'up') {
    if (!existsSync(opts.envFile)) throw new Error('Missing environment file: ' + opts.envFile + ' (copy deploy/quadlet/frontend.env.example first).');
    run('systemctl', ['--user', 'daemon-reload']);
    run('systemctl', ['--user', 'start', 'booeluo-frontend.service']);
    return;
  }
  if (action === 'down') { run('systemctl', ['--user', 'stop', 'booeluo-frontend.service']); return; }
  if (action === 'restart') { run('systemctl', ['--user', 'restart', 'booeluo-frontend.service']); return; }
  if (action === 'status') { run('systemctl', ['--user', 'status', '--no-pager', 'booeluo-frontend.service']); return; }
  if (action === 'logs') { run('journalctl', ['--user', '-u', 'booeluo-frontend.service', '-n', '100', '--no-pager']); return; }
  console.log('Usage: node scripts/quadlet.ts <check|render [DIR]|build|up|down|restart|status|logs>');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
