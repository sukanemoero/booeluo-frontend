import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, chmodSync, lstatSync } from 'node:fs';
import path from 'node:path';
import { launchDefaults, loadLaunch, readConfig, ROOT } from './launch.ts';
const action = process.argv[2];
try {
  if (action !== 'up' && action !== 'down' && action !== 'config') throw new Error('Use up, down, or config.');
  if (process.argv.length !== 3) throw new Error('Static container mode is offline only; use the loopback host gateway for live integration.');
  const settings = loadLaunch();
  const engine = process.env.CONTAINER_ENGINE ?? 'docker';
  if (engine !== 'docker' && engine !== 'podman') throw new Error('CONTAINER_ENGINE must be docker or podman.');
  const environment: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('COMPOSE_') && !(key in launchDefaults)));
  Object.assign(environment, settings, { COMPOSE_DISABLE_ENV_FILE: '1' });
  if (action !== 'down') {
    const config = readConfig(settings);
    if (config.dataSource.mode !== 'offline') throw new Error('Static container mode is offline only; use the loopback host gateway for live integration.');
    // Never mount the source YAML or private launcher settings. Use a unique
    // validated JSON snapshot, retained for container restarts until removed manually.
    const base = path.join(ROOT, '.artifacts');
    mkdirSync(base, { recursive: true });
    if (!lstatSync(base).isDirectory() || lstatSync(base).isSymbolicLink()) throw new Error('Unsafe .artifacts directory.');
    const dir = mkdtempSync(path.join(base, 'runtime-config-'));
    chmodSync(dir, 0o755);
    const file = path.join(dir, 'runtime-config.json');
    writeFileSync(file, JSON.stringify(config) + '\n', { mode: 0o644, flag: 'wx' });
    environment.BOOELUO_WEB_CONFIG_FILE = file;
  }
  const args = ['compose', '--project-directory', ROOT, '-f', path.join(ROOT, 'compose.yaml'), '--env-file', path.join(ROOT, 'deploy/empty.env'), '--project-name', settings.COMPOSE_PROJECT_NAME, ...(action === 'up' ? ['up', '--build', '--detach', '--force-recreate', 'frontend'] : action === 'down' ? ['down'] : ['config', '--quiet'])];
  const child = spawn(engine, args, { cwd: ROOT, env: environment, stdio: 'inherit', shell: false });
  child.on('error', () => { console.error('The explicitly selected container engine/Compose provider is unavailable.'); process.exitCode = 1; });
  child.on('exit', (code) => { process.exitCode = code ?? 1; });
} catch (error) { console.error(error instanceof Error ? error.message : 'Compose launch failed.'); process.exitCode = 1; }
