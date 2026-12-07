import { defineConfig } from 'vite';
import { loadLaunch, readConfig, ROOT } from './scripts/launch.ts';
import { runtimeConfigPlugin } from './scripts/runtime-plugin.ts';
export default defineConfig(({ command }) => {
  const launch = command === 'serve' ? loadLaunch() : null;
  return {
    root: ROOT,
    envDir: false,
    envPrefix: [],
    plugins: launch ? [runtimeConfigPlugin(readConfig(launch), Number(launch.BOOELUO_WEB_DEV_PORT))] : [],
    // Vite's built-in TS/JSX transform is sufficient. No unused UI/build plugin.
    esbuild: { jsx: 'automatic' },
    build: { target: 'es2022', sourcemap: false, outDir: 'dist', emptyOutDir: true },
    server: {
      host: '127.0.0.1', port: Number(launch?.BOOELUO_WEB_DEV_PORT ?? 5173), strictPort: true,
      allowedHosts: ['localhost'], cors: false,
      fs: { strict: true, allow: [ROOT], deny: ['**/.env', '**/.env.*', '**/*.{crt,pem,key}', '**/.git/**', '**/conf/**', '**/deploy/**', '**/scripts/**', '**/docs/**', '**/tests/**', '**/*.local.json'] },
    },
  };
});
