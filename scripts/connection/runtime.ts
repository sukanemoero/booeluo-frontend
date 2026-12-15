import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { parseConfig, type RuntimeConfig } from '../../src/app/config.ts';
import { createLocalGateway } from '../gateway.ts';
import { openVault, resolveVaultPaths } from './age-vault.ts';
import { connectionFailure, createConnectionManager } from './manager.ts';

type Runtime = { config: RuntimeConfig; handle(req: IncomingMessage, res: ServerResponse): boolean; close(): void };
/** Preserve default Offline and legacy Live Mode. Managed Live Mode is an explicit
 * shell selection; a new per-launch namespace prevents old tabs from addressing
 * a different backend after restart, including media, SSE and upload requests.
 */
export function createFrontendRuntime(config: RuntimeConfig, port: number, root: string, gatewayEnv: NodeJS.ProcessEnv): Runtime {
  if (config.dataSource.mode !== 'live') return { config, handle: () => false, close() {} };
  const paths = resolveVaultPaths(root);
  if (!paths) {
    const gateway = createLocalGateway(port, root, gatewayEnv);
    return { config, handle: gateway, close() {} };
  }
  const runtimeId = randomBytes(16).toString('hex');
  const prefix = '/connection-runtime/' + runtimeId;
  const publicConfig = parseConfig({ ...config, dataSource: { mode: 'live', runtimeId } });
  const opened = openVault(paths);
  let manager: ReturnType<typeof createConnectionManager>;
  try { manager = createConnectionManager(port, root, gatewayEnv, opened.store, opened.initial, paths.source.kind); }
  catch (error) { opened.store.close(); throw error; }
  return {
    config: publicConfig,
    handle(req, res) {
      const raw = req.url ?? '';
      if (raw.startsWith(prefix + '/')) {
        req.url = raw.slice(prefix.length);
        try { if (!manager.handle(req, res)) connectionFailure(res, 404, 'connection_route_not_allowed'); }
        finally { req.url = raw; }
        return true;
      }
      if (/^\/(?:connection-runtime|v1|health)(?:\/|\?|$)/.test(raw)) { connectionFailure(res, 409, 'connection_runtime_changed'); return true; }
      return false;
    },
    close: manager.close,
  };
}
