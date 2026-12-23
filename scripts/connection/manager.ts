import type { IncomingMessage, ServerResponse } from 'node:http';
import { createLocalGateway, readLegacyConnection } from '../gateway.ts';
import { isLocalRequest, isTrustedGatewayPeer } from '../gateway-policy.ts';
import { ConnectionError, editedProfile, emptyVault, exact, findProfile, maxProfiles, nextRevision, profileName, type VaultData } from './model.ts';
import { randomUUID } from 'node:crypto';
import type { VaultStore } from './vault-store.ts';
import type { KeyProvider } from './identity-source.ts';
import { testConnection } from './probe.ts';
import { RequestFence } from './request-fence.ts';
import { classifyGatewayRoute } from '../gateway-policy.ts';
import { networkMode } from '../../packages/transport/endpoint.ts';

const route = '/v1/frontend/connection';
export function connectionResponse(res: ServerResponse, status: number, body: unknown): void {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'", 'Referrer-Policy': 'no-referrer' });
  res.end(JSON.stringify(body));
}
export function connectionFailure(res: ServerResponse, status: number, code: string): void {
  connectionResponse(res, status, { error: { code, message: 'Local connection operation rejected or unavailable.' } });
}
async function readBody(req: IncomingMessage): Promise<unknown> {
  const length = req.headers['content-length'];
  if (req.headers['content-type']?.split(';')[0]?.trim() !== 'application/json' || req.headers['transfer-encoding'] !== undefined || typeof length !== 'string' || !/^[1-9][0-9]{0,4}$/.test(length) || Number(length) > 8192) throw new ConnectionError('invalid_connection_body');
  const chunks: Buffer[] = [];
  let total = 0;
  const deadline = setTimeout(() => req.destroy(), 5000);
  try {
    for await (const chunk of req) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += bytes.byteLength;
      if (total > 8192 || total > Number(length)) throw new ConnectionError('invalid_connection_body');
      chunks.push(bytes);
    }
    if (total !== Number(length)) throw new ConnectionError('invalid_connection_body');
    const body = Buffer.concat(chunks);
    try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)); }
    catch { throw new ConnectionError('invalid_connection_body'); }
    finally { body.fill(0); }
  } finally { clearTimeout(deadline); for (const chunk of chunks) chunk.fill(0); }
}
export function createConnectionManager(port: number, root: string, legacyEnv: NodeJS.ProcessEnv, store: VaultStore, initial: VaultData | null, keyProvider: KeyProvider = 'passphrase', prepareReload?: () => () => void) {
  let data = initial;
  let locked = false;
  let failed = false;
  let testing = false;
  let runningId = data?.activeId ?? null;
  let epoch = 0;
  const fence = new RequestFence();
  const startup = data?.profiles.find(p => p.id === runningId);
  let gateway: ReturnType<typeof createLocalGateway> | null = null;
  if (startup) { try { gateway = createLocalGateway(port, root, legacyEnv, startup); } catch { /* A migrated profile can require explicit reconfiguration. */ } }
  // Do not retain a second reference to the decrypted startup registry.
  initial = null;
  const summary = () => ({
    state: locked ? 'locked' : data ? 'unlocked' : 'uninitialized',
    keyProvider,
    networkMode: networkMode(),
    revision: data?.revision ?? null,
    activeId: data?.activeId ?? null,
    runningId: gateway ? runningId : null,
    applyRequired: !locked && !!data && (data.activeId !== runningId || (data.activeId !== null && gateway === null)),
    activeWrites: fence.activeWrites,
    uncertainWrites: fence.uncertainWrites,
    legacyAvailable: !!legacyEnv.BOOELUO_API_URL && !!legacyEnv.BOOELUO_API_CLIENT_TOKEN_FILE,
    recoveryRequired: failed,
    profiles: data?.profiles.map(p => ({ id: p.id, name: p.name, url: p.url, clientConfigured: true, adminConfigured: p.adminToken !== null, privateCA: !!p.caPem })) ?? [],
  });
  function lock(): void { locked = true; data = null; gateway = null; fence.closeReads(); }
  function commit(next: VaultData): void {
    // Refuse oversized registries before touching persistence or locking it.
    if (Buffer.byteLength(JSON.stringify(next)) > 65536) throw new ConnectionError('connection_vault_capacity', 409);
    try {
      store.save(next);
      // Never retain an old credential for new requests after replacing or
      // deleting its running profile. Other profile edits cannot retarget it.
      const current = next.profiles.find(p => p.id === runningId);
      const previous = data?.profiles.find(p => p.id === runningId);
      if (gateway && (!current || !previous || current.url !== previous.url || current.clientToken !== previous.clientToken || current.adminToken !== previous.adminToken || (current.caPem ?? null) !== (previous.caPem ?? null))) { gateway = null; fence.closeReads(); }
      data = next;
    }
    catch { failed = true; lock(); throw new ConnectionError('connection_vault_write_failed', 503); }
  }
  async function mutate(req: IncomingMessage, res: ServerResponse, admittedEpoch: number): Promise<void> {
    const raw = await readBody(req);
    if (res.destroyed || admittedEpoch !== epoch) throw new ConnectionError('connection_runtime_changed', 409);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ConnectionError('invalid_connection_input');
    const body = raw as Record<string, unknown>;
    if (locked) throw new ConnectionError('connection_vault_locked', 409);
    if (body.expectedRevision !== (data?.revision ?? null)) throw new ConnectionError('connection_revision_conflict', 409);
    if (body.action === 'initialize') {
      exact(body, ['action', 'expectedRevision']);
      if (data) throw new ConnectionError('connection_vault_exists', 409);
      commit(emptyVault());
    } else if (body.action === 'lock') {
      exact(body, ['action', 'expectedRevision']);
      lock();
    } else {
      if (!data) throw new ConnectionError('connection_vault_uninitialized', 409);
      if (body.action === 'test') {
        exact(body, ['action', 'expectedRevision', 'id']);
        if (testing) throw new ConnectionError('connection_test_busy', 429);
        const target = findProfile(data, body.id);
        testing = true;
        try {
          const observed = await testConnection(target, port);
          if (locked || data?.revision !== body.expectedRevision) throw new ConnectionError('connection_revision_conflict', 409);
          connectionResponse(res, 200, { ...summary(), probe: { id: target.id, ...observed } }); return;
        } finally { testing = false; }
      } else if (body.action === 'save') {
        const keys = ['action', 'expectedRevision', 'id', 'name', 'url', 'clientToken', 'adminToken', 'removeAdmin'];
        if (Object.hasOwn(body,'caMode') || Object.hasOwn(body,'caPem')) keys.push('caMode','caPem');
        exact(body, keys);
        const profile = editedProfile(data, body, port);
        const profiles = data.profiles.some(p => p.id === profile.id) ? data.profiles.map(p => p.id === profile.id ? profile : p) : [...data.profiles, profile];
        commit({ ...data, revision: nextRevision(data), profiles });
      } else if (body.action === 'apply') {
        exact(body, ['action', 'expectedRevision', 'id', 'reconciled']);
        if (typeof body.reconciled !== 'boolean') throw new ConnectionError('invalid_connection_input');
        if (!prepareReload) throw new ConnectionError('connection_reload_unavailable', 409);
        if (testing || fence.activeWrites > 0) throw new ConnectionError('connection_writes_in_progress', 409);
        if (fence.uncertainWrites && !body.reconciled) throw new ConnectionError('connection_reconciliation_required', 409);
        const selected = body.id === null ? null : findProfile(data, body.id);
        // Validate everything before persisting. No await between the fence
        // check, atomic save, namespace rotation and gateway replacement.
        let replacement: ReturnType<typeof createLocalGateway> | null = null;
        if (selected) { try { replacement = createLocalGateway(port, root, legacyEnv, selected); } catch (error) { throw new ConnectionError(error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : 'invalid_backend_endpoint', 409); } }
        const publishGeneration = prepareReload();
        commit({ ...data, activeId: selected?.id ?? null, revision: nextRevision(data) });
        gateway = replacement;
        runningId = selected?.id ?? null;
        epoch++;
        publishGeneration();
        fence.advance();
      } else if (body.action === 'remove') {
        exact(body, ['action', 'expectedRevision', 'id']);
        const id = findProfile(data, body.id).id;
        commit({ ...data, revision: nextRevision(data), profiles: data.profiles.filter(p => p.id !== id), activeId: data.activeId === id ? null : data.activeId });
      } else if (body.action === 'importLegacy') {
        exact(body, ['action', 'expectedRevision', 'name']);
        if (data.profiles.length >= maxProfiles) throw new ConnectionError('connection_profile_limit');
        const name = profileName(body.name);
        let connection;
        try { connection = readLegacyConnection(port, root, legacyEnv); }
        catch { throw new ConnectionError('connection_legacy_unavailable'); }
        commit({ ...data, revision: nextRevision(data), profiles: [...data.profiles, { ...connection, id: randomUUID(), name }] });
      } else throw new ConnectionError('invalid_connection_action');
    }
    connectionResponse(res, 200, summary());
  }
  return {
    handle(req: IncomingMessage, res: ServerResponse): boolean {
      const raw = req.url ?? '';
      if (raw === route) {
        const method = req.method ?? '';
        if (!isTrustedGatewayPeer(req) || !isLocalRequest(req.headers, port, method, legacyEnv.BOOELUO_WEB_PUBLIC_HOST)) { connectionFailure(res, 403, 'origin_not_allowed'); return true; }
        if (method === 'GET') connectionResponse(res, 200, summary());
        else if (method === 'POST') void mutate(req, res, epoch).catch(error => connectionFailure(res, error instanceof ConnectionError ? error.status : 503, error instanceof ConnectionError ? error.code : 'connection_operation_failed'));
        else connectionFailure(res, 405, 'connection_method_not_allowed');
        return true;
      }
      if (raw.startsWith(route + '?') || raw.startsWith(route + '/')) { connectionFailure(res, 404, 'connection_route_not_allowed'); return true; }
      if (gateway && /^\/(?:v1|health)(?:\/|\?|$)/.test(raw)) {
        const method = req.method ?? '';
        const pathname = raw.split('?')[0] ?? '';
        // Count admitted mutating routes across all browser tabs; rejected
        // origins/unknown paths cannot make the reconciliation latch sticky.
        const route = classifyGatewayRoute(method, pathname);
        const admitted = !!route && isTrustedGatewayPeer(req) && isLocalRequest(req.headers, port, method, legacyEnv.BOOELUO_WEB_PUBLIC_HOST);
        const undo = admitted ? fence.track(res, method !== 'GET' && method !== 'HEAD') : undefined;
        try {
          if (gateway(req, res)) return true;
        } catch (error) {
          if (admitted && !res.headersSent) connectionFailure(res, 503, 'connection_operation_failed');
          else res.destroy();
          return true;
        }
        undo?.();
      }
      if (/^\/(?:v1|health)(?:\/|\?|$)/.test(raw)) { connectionFailure(res, 503, locked ? 'connection_vault_locked' : 'connection_backend_not_selected'); return true; }
      return false;
    },
    close() { lock(); store.close(); },
  };
}
