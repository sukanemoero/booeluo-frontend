import { createServer } from 'vite';
import { parseLaunchArgs } from './launch.ts';
import { frontendConfig } from '../vite.config.ts';

async function main() {
  const live = parseLaunchArgs(process.argv.slice(2));
  // Reuse the same loopback-only Vite configuration without treating --live
  // as a Vite flag or changing the build's import.meta.env.MODE.
  const server = await createServer({ ...frontendConfig('serve', live), configFile: false });
  try {
    await server.listen();
    server.printUrls();
    let stopping = false;
    const stop = () => { if (stopping) return; stopping = true; void server.close().catch(() => { process.exitCode = 1; }); };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  } catch (error) {
    await server.close();
    throw error;
  }
}
void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Frontend startup failed.');
  process.exitCode = 1;
});
