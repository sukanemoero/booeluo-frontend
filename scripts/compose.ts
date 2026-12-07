import { spawn } from 'node:child_process';
import path from 'node:path';
import { configPath, launchDefaults, loadLaunch, readConfig, ROOT } from './launch.ts';
const action = process.argv[2];
try {
  if (action !== 'up' && action !== 'down' && action !== 'config')
    throw new Error('Use up, down, or config.');
  const settings = loadLaunch();
  if (action !== 'down' && readConfig(settings).dataSource.mode !== 'offline')
    throw new Error('Static container mode is offline only; use the loopback host gateway for live integration.');
  const engine = process.env.CONTAINER_ENGINE ?? 'docker';
  if (engine !== 'docker' && engine !== 'podman')
    throw new Error('CONTAINER_ENGINE must be docker or podman.');
  const environment: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('COMPOSE_') && !(key in launchDefaults)));
  Object.assign(environment, settings, { BOOELUO_WEB_CONFIG_FILE: configPath(settings), COMPOSE_DISABLE_ENV_FILE: '1' });
  const args = ['compose', '--project-directory', ROOT, '-f', path.join(ROOT, 'compose.yaml'), '--env-file', path.join(ROOT, 'deploy/empty.env'), '--project-name', settings.COMPOSE_PROJECT_NAME, ...(action === 'up' ? ['up', '--build', '--detach', '--force-recreate', 'frontend'] : action === 'down' ? ['down'] : ['config', '--quiet'])];
  const child = spawn(engine, args, { cwd: ROOT, env: environment, stdio: 'inherit', shell: false });
  child.on('error', () => { console.error('The explicitly selected container engine/Compose provider is unavailable.'); process.exitCode = 1; });
  child.on('exit', (code) => { process.exitCode = code ?? 1; });
}
catch (error) {
  console.error(error instanceof Error ? error.message : 'Compose launch failed.');
  process.exitCode = 1;
}
