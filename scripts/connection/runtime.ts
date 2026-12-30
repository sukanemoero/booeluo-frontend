import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { parseConfig, type RuntimeConfig } from '../../src/app/config.ts';
import { createMultiServiceBff, loadBffConfig } from '../bff/index.ts';
import { createLocalGateway } from '../gateway.ts';
import { openVault, resolveVaultPaths } from './age-vault.ts';
import { connectionFailure, createConnectionManager } from './manager.ts';

type Runtime = { readonly config: RuntimeConfig; handle(req: IncomingMessage, res: ServerResponse): boolean; close(): void };
/** A managed runtime may publish a new generation only through its local
 * manager's guarded apply action. Existing documents never rebind their
 * namespace; fresh loads obtain the new public snapshot. No process restart
 * or deployment-management permission is needed.
 */
export function createFrontendRuntime(config: RuntimeConfig, port: number, root: string, gatewayEnv: NodeJS.ProcessEnv): Runtime {
  if (config.dataSource.mode !== 'live') return { config, handle: () => false, close() {} };
  // Multi-service BFF mode takes precedence when explicit Core/Security/Backend
  // peer endpoints are configured for four-service mesh operation.
  const bffConfig = loadBffConfig(port, root, gatewayEnv);
  if (bffConfig) {
    const bff = createMultiServiceBff(bffConfig);
    const rawLimit = bff.coreConfigured ? gatewayEnv.BOOELUO_CORE_MAX_UPLOAD_BYTES : undefined;
    const maxFileBytes = rawLimit === undefined ? config.modules.upload.maxFileBytes : Number(rawLimit);
    if (rawLimit !== undefined && (!/^[1-9][0-9]*$/.test(rawLimit) || maxFileBytes < 1048576 || maxFileBytes > 67108864)) {
      throw new Error('BOOELUO_CORE_MAX_UPLOAD_BYTES must be 1048576..67108864.');
    }
    const backendRoles = gatewayEnv.BOOELUO_BACKEND_ROLES?.split(',');
    const publicConfig = parseConfig({
      ...config,
      modules: { ...config.modules, upload: { ...config.modules.upload, maxFileBytes } },
      dataSource: { mode: 'live', bffAuth: bff.authConfigured, coreConfigured: bff.coreConfigured, ...(backendRoles ? { backendRoles } : {}) },
    });
    return {
      config: publicConfig,
      handle: bff.handle,
      close() {},
    };
  }
  const paths = resolveVaultPaths(root);
  if (!paths) {
    const gateway = createLocalGateway(port, root, gatewayEnv);
    return { config, handle: gateway, close() {} };
  }
  function generation() {
    const runtimeId = randomBytes(16).toString('hex');
    return { prefix: '/connection-runtime/' + runtimeId, config: parseConfig({ ...config, dataSource: { mode: 'live', runtimeId } }) };
  }
  let current = generation();
  const prepareReload = () => {
    const next = generation();
    return () => { current = next; };
  };
  const opened = openVault(paths);
  let manager: ReturnType<typeof createConnectionManager>;
  try { manager = createConnectionManager(port, root, gatewayEnv, opened.store, opened.initial, paths.source.kind, prepareReload); }
  catch (error) { opened.store.close(); throw error; }
  return {
    get config() { return current.config; },
    handle(req, res) {
      const raw = req.url ?? '';
      const prefix = current.prefix;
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
