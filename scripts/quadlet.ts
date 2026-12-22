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
  return options;
}

export function renderQuadletUnit(options: QuadletRenderOptions, root = ROOT): string {
  const valid = validateQuadletOptions(options);
  const template = readFileSync(path.join(root, 'deploy/quadlet/booeluo-frontend.container.template'), 'utf8');
  return template
    .replaceAll('{{IMAGE}}', valid.image)
    .replaceAll('{{NETWORK}}', valid.network)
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

function run(cmd: string, args: readonly string[]): void {
  const result = spawnSync(cmd, args, { stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function main(): void {
  const [action = 'help', ...rest] = process.argv.slice(2);
  const opts = defaultQuadletOptions();
  const outDir = rest[0] || process.env.BOOELUO_QUADLET_OUT_DIR || path.join(process.env.HOME || '/tmp', '.config/containers/systemd');
  if (action === 'render') {
    mkdirSync(outDir, { recursive: true, mode: 0o700 });
    const unit = renderQuadletUnit(opts);
    writeFileSync(path.join(outDir, 'booeluo-frontend.container'), unit, { mode: 0o600 });
    if (opts.network === 'booeluo-frontend.network') {
      writeFileSync(path.join(outDir, 'booeluo-frontend.network'), renderQuadletNetwork('booeluo-frontend'), { mode: 0o600 });
    }
    console.log('Rendered Rootless Podman Quadlet unit(s) to ' + outDir);
    return;
  }
  if (action === 'check') {
    const unit = renderQuadletUnit(opts);
    if (unit.includes('Network=host') || unit.includes('docker.sock') || unit.includes('podman.sock')) {
      throw new Error('Quadlet security invariant failed.');
    }
    console.log('Quadlet configuration valid (image=' + opts.image + ', network=' + opts.network + ').');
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
