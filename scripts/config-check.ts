import { loadLaunch, parseLaunchArgs, readLaunchConfig, ROOT } from './launch.ts';
import { createLocalGateway } from './gateway.ts';
import { resolveVaultPaths } from './connection/age-vault.ts';
try {
  const settings = loadLaunch();
  const { config, gatewayEnv } = readLaunchConfig(settings, ROOT, process.env, parseLaunchArgs(process.argv.slice(2)));
  if (config.dataSource.mode === 'live') {
    const vault = resolveVaultPaths(ROOT);
    if (vault) console.log('Configuration valid: mode=live, key provider=' + vault.source.kind + ', managed vault paths and pinned age tools checked. Key not retrieved, vault not unlocked; connectivity not tested.');
    else {
      // Validate both supported launch ports and the actual token files without network I/O.
      createLocalGateway(Number(settings.BOOELUO_WEB_DEV_PORT), ROOT, gatewayEnv);
      createLocalGateway(Number(settings.BOOELUO_WEB_HOST_PORT), ROOT, gatewayEnv);
      console.log('Configuration valid: schema=' + config.schemaVersion + ', mode=live. Local backend address and token files validated; connectivity not tested.');
    }
  } else console.log(`Configuration valid: schema=${config.schemaVersion}, mode=offline. Backend access intentionally disabled.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Invalid configuration.');
  process.exitCode = 1;
}
