import { readFileSync } from 'node:fs';
import { defineConfig, type UserConfig } from 'vite';
import { loadLaunch, readLaunchConfig, ROOT } from './scripts/launch.ts';
import { runtimeConfigPlugin } from './scripts/runtime-plugin.ts';
export function frontendConfig(command: 'serve' | 'build', live = false): UserConfig {
  const launch = command === 'serve' ? loadLaunch() : null;
  const selected = launch ? readLaunchConfig(launch, ROOT, process.env, live) : null;
  // Only a complete public revision may enter the SPA, never the build environment.
  const commit = command === 'build' ? process.env.BOOELUO_BUILD_COMMIT : undefined;
  return {
    define: { __BOOELUO_REVISION__: JSON.stringify(commit && /^[a-f0-9]{64}$/.test(commit) ? commit : null) },
    root: ROOT, envDir: false, envPrefix: [],
    plugins: launch && selected ? [runtimeConfigPlugin(selected.config, Number(launch.BOOELUO_WEB_DEV_PORT), selected.gatewayEnv)] : [{
      name: 'project-license',
      apply: 'build',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'LICENSE.txt', source: readFileSync(new URL('./LICENSE', import.meta.url)) });
      },
    }],
    esbuild: { jsx: 'automatic' },
    build: {
      target: 'es2022', sourcemap: false, outDir: 'dist', emptyOutDir: true,
      license: { fileName: 'THIRD_PARTY_LICENSES.txt' },
    },
    server: {
      host: '127.0.0.1', port: Number(launch?.BOOELUO_WEB_DEV_PORT ?? 5173), strictPort: true,
      allowedHosts: ['localhost'], cors: false,
      watch: { ignored: ['**/.vault/**'] },
      fs: { strict: true, allow: [ROOT], deny: ['**/.env', '**/.env.*', '**/*.{crt,pem,key}', '**/.git/**', '**/conf/**', '**/deploy/**', '**/scripts/**', '**/packages/**', '**/apps/**', '**/docs/**', '**/tests/**', '**/.artifacts/**', '**/.vault', '**/.vault/**', '**/*.age', '**/*.identity', '**/*.sqlite3*', '**/secrets/**', '**/*.local.json', '**/*.local.yaml', '**/*.local.yml'] },
    },
  };
}
export default defineConfig(({ command }) => frontendConfig(command));
