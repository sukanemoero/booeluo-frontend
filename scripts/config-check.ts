import { loadLaunch, readConfig } from './launch.ts';
try {
  const config = readConfig(loadLaunch());
  console.log(`Configuration valid: schema=${config.schemaVersion}, mode=${config.dataSource.mode}. No backend configured.`);
}
catch (error) {
  console.error(error instanceof Error ? error.message : 'Invalid configuration.');
  process.exitCode = 1;
}
