import { validEndpoint } from '../../core/connection-endpoint.ts';
import type { HttpClient } from '../../infrastructure/http/client.ts';
import { array, bool, integer, invalidResponse, record, string } from '../../infrastructure/http/client.ts';
import { AppError, safeError } from '../../core/errors.ts';
import type { RequestContext } from '../../core/contracts.ts';
import { HealthProbeError, type HealthDetail, type ServiceHealth, type SystemAPI, type ProbePath, type ProbeObservation } from './contract.ts';
import { mapUploadPlanCatalog } from './ai-catalog.ts';
import { mapMessagingOverview } from './messaging-model.ts';

const requiredRoles = ['api', 'coordinator', 'outbox', 'worker-embedding', 'worker-ingestion', 'worker-metadata'];
const code = (value: unknown): string => typeof value === 'string' && /^[a-z0-9_:-]{1,80}$/i.test(value) ? value : 'unknown';
const label = (value: unknown): string => typeof value === 'string' && /^[a-z0-9._:/@+ -]{1,160}$/i.test(value) && !value.includes('://') ? value : '—';
const metric = (value:unknown):string => typeof value==='number' && Number.isSafeInteger(value) && value>=0 ? String(value) : '—';
const failure = (error: unknown) => safeError(error).code;
const reason = (prefix: string, result: PromiseSettledResult<unknown>) => result.status === 'rejected' ? prefix + '_' + failure(result.reason) : prefix + '_unconfirmed';
function details(path: string, more: readonly HealthDetail[] = []): HealthDetail[] {
  return [{ label: 'Backend API', value: path }, ...more];
}
/** A slow optional dependency must not turn an observed API into a false offline state. */
async function bounded<T>(read: (context: RequestContext) => Promise<T>, parent: AbortSignal | undefined, timeout: number): Promise<T> {
  const ctrl = new AbortController();
  const abort = () => ctrl.abort();
  if (parent?.aborted) throw new AppError('canceled', 'Canceled.');
  parent?.addEventListener('abort', abort, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let rejectAbort: (() => void) | undefined;
  try {
    return await Promise.race([
      read({ signal: ctrl.signal }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => { reject(new AppError('timeout', 'Status probe timed out.')); ctrl.abort(); }, timeout); }),
      new Promise<never>((_, reject) => { rejectAbort = () => reject(new AppError('canceled', 'Canceled.')); ctrl.signal.addEventListener('abort', rejectAbort, { once: true }); if (ctrl.signal.aborted) rejectAbort(); }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (rejectAbort) ctrl.signal.removeEventListener('abort', rejectAbort);
    parent?.removeEventListener('abort', abort);
  }
}
function readAI(value: unknown) {
  const r = record(value);
  const enabled = bool(r.enabled);
  const caps = array(r.capabilities).map((v) => {
    const c = record(v);
    return { name: code(c.capability), configured: bool(c.configured), ready: bool(c.ready), profile: label(c.profile_id), model: label(c.model), connection: label(c.connection), blocked: code(c.blocked_code) };
  });
  const uploadPlans = mapUploadPlanCatalog(r);
  const aiPlanAvailable = uploadPlans.plans.some((p) => p.ai && p.available);
  const configured = caps.filter((c) => c.configured);
  const state: ServiceHealth['state'] = !enabled ? 'disabled' : configured.length === 0 ? 'degraded' : configured.every((c) => c.ready) && aiPlanAvailable ? 'online' : 'degraded';
  const service: ServiceHealth = { id: 'ai', state, reason: !enabled ? 'ai_disabled' : state === 'online' ? 'ai_ready_reported' : configured.length === 0 ? 'ai_not_configured' : 'ai_capability_blocked', details: details('/v1/system/ai', [
    { label: 'Default upload plan', value: uploadPlans.defaultPlan ?? 'not confirmed' },
    ...uploadPlans.plans.map((p) => ({ label: p.version, value: p.available ? 'available' : p.reason })),
    ...caps.map((c) => ({ label: c.name, value: !c.configured ? 'not configured' : `${c.ready ? 'ready (reported)' : c.blocked} · ${c.profile} · ${c.model} · ${c.connection}` })),
    { label: 'Provider endpoint', value: 'Not exposed by the backend status contract' },
    { label: 'Probe', value: 'Capability/readiness snapshot, not a live inference test' },
  ]) };
  return { enabled, aiPlanAvailable, uploadPlans, service };
}
function readRoles(value: unknown, aiEnabled: boolean, deployment: Deployment) {
  const r = record(value);
  if (r.status !== 'ok' && r.status !== 'degraded' && r.status !== 'failing') return invalidResponse();
  const roles = array(r.roles).map((v) => {
    const role = record(v);
    return { name: string(role.role), status: code(role.status), ready: integer(role.ready_instances), instances: array(role.instances).map(record) };
  });
  const expected = deployment.backendRoles ?? (deployment.coreConfigured
    ? ['api', 'coordinator', 'outbox', ...roles.map(role => role.name).filter(name => name.startsWith('worker-'))]
    : aiEnabled ? [...requiredRoles, 'worker-attributes', 'worker-vision'] : requiredRoles);
  const roleDetails = [...new Set([...expected,...roles.map(r=>r.name)])].map((name) => {
    const role = roles.find((x) => x.name === name);
    return { label: name, value: role ? `${role.ready} ready · ${role.status}` : 'missing from health snapshot' };
  });
  const missing = expected.filter((name) => !roles.some((role) => role.name === name && role.ready > 0));
  const unhealthy = roles.some((role) => expected.includes(role.name) && role.status !== 'ok');
  const allReady = missing.length === 0 && !unhealthy;
  const ingestion = roles.find((role) => role.name === 'worker-ingestion');
  const current = ingestion?.instances.filter((i) => i.stale === false && i.status !== 'stopped') ?? [];
  const scannerChecks = current.flatMap((i) => array(i.checks).map(record).filter((c) => c.name === 'malware_scanner'));
  const scannerObserved = current.length > 0 && current.every((i) => array(i.checks).map(record).some((c) => c.name === 'malware_scanner'));
  const scannerState: ServiceHealth['state'] = scannerChecks.some((c) => c.status !== 'ok') ? 'degraded' : scannerObserved ? 'online' : 'unknown';
  const scannerReason = scannerState === 'unknown' ? 'scanner_unobserved' : scannerState === 'online' ? 'scanner_ready' : code(scannerChecks.find((c) => c.status !== 'ok')?.code);
  const scanner: ServiceHealth = { id: 'scanner', state: scannerState, reason: scannerReason, details: details('/v1/system/health', [
    { label: 'Source', value: 'worker-ingestion / malware_scanner' },
    ...scannerChecks.map((c, index) => ({ label: `Check ${index + 1}`, value: `${code(c.status)} / ${code(c.code)}` })),
    { label: 'Scanner endpoint', value: 'Not exposed by the backend health contract' },
  ]) };
  const workers: ServiceHealth = { id: 'workers', state: allReady ? 'online' : 'degraded', reason: missing.length ? 'required_roles_missing' : allReady ? 'workers_ready' : 'workers_degraded', details: details('/v1/system/health', [
    ...roleDetails,
    ...roles.flatMap(role=>role.instances.filter(i=>i.stale===false&&i.status!=='stopped').flatMap((i,index)=>array(i.checks??[]).map(record).map(c=>({label:`${label(role.name)} / ${index+1} / ${code(c.name)}`,value:`${code(c.status)} / ${code(c.code)} · ${metric(c.duration_ms)} ms` })))),
    { label: 'Observed at', value: label(r.generated_at) },
  ]) };
  return { status: r.status, scanner, workers };
}
function parseServiceState(value: unknown): ServiceHealth['state'] {
  return value === 'online' || value === 'degraded' || value === 'offline' || value === 'disabled' || value === 'unknown' ? value : 'unknown';
}
function readMultiServiceReadiness(value: unknown): readonly ServiceHealth[] {
  const root = record(value);
  const sec = record(root.security);
  const core = record(root.core);
  const backend = record(root.backend);
  const coreCaps = core.capabilities && typeof core.capabilities === 'object' && !Array.isArray(core.capabilities) ? core.capabilities as Record<string, unknown> : null;
  const coreDetails: HealthDetail[] = [
    { label: 'BFF Readiness', value: '/v1/frontend/readiness · /core/v1/readiness' },
    ...(coreCaps ? [
      { label: 'Resource Registry', value: coreCaps.resource_registry === true ? 'enabled' : 'disabled' },
      { label: 'Registry Snapshots', value: coreCaps.registry_snapshots === true ? 'enabled' : 'disabled' },
      { label: 'Service Delegation', value: coreCaps.service_delegation === true ? 'enabled' : 'disabled' },
      { label: 'Ingestion capability', value: coreCaps.ingestion === true ? 'available' : 'unavailable' },
    ] : []),
  ];
  return [
    { id: 'security', state: parseServiceState(sec.state), reason: code(sec.reason), details: [{ label: 'OIDC Authority', value: sec.configured === true ? 'configured' : 'not configured' }] },
    { id: 'core', state: parseServiceState(core.state), reason: code(core.reason), details: coreDetails },
    { id: 'backend', state: parseServiceState(backend.state), reason: code(backend.reason), details: [{ label: 'BFF Readiness', value: '/v1/frontend/readiness' }, { label: 'Backend audience', value: backend.audience_configured === true ? 'configured' : 'pending peer contract' }] },
  ];
}
type Deployment = { coreConfigured?: boolean; backendRoles?: readonly string[]; bffAuth?: boolean; isAuthenticated?: () => boolean };
export function createLiveSystemAPI(http: HttpClient, timeoutMs = 3000, deployment: Deployment = {}): SystemAPI {
  const core = deployment.coreConfigured === true;
  const postsPath = core ? '/core/v1/posts' : '/v1/booru/posts';
  return { async readHealth(context) {
    // All probes have one shorter deadline and execute concurrently. The
    // outer StatusController owns the total budget and last-request-wins.
    const budget = Math.max(25, Math.floor(timeoutMs * 0.8));
    const observations = new Map<ProbePath, ProbeObservation>();
    const skipProtected = deployment.bffAuth === true && deployment.isAuthenticated?.() === false;
    const probe = async (path: ProbePath, query?: Record<string, string | number>) => {
      const started = performance.now();
      try {
        const value = await bounded((ctx) => http.get(path, query, ctx), context?.signal, budget);
        observations.set(path, {path,state:'responded',elapsedMs:Math.max(0,Math.round(performance.now()-started)),reason:'http_json_received'});
        return value;
      } catch(error) {
        const reason = failure(error);
        observations.set(path, {path,state:reason==='offline'||reason==='timeout'?'unavailable':'unknown',elapsedMs:null,reason});
        throw error;
      }
    };
    const [bffReadiness, live, ready, booru, health, ai, diag, messaging, ingestion] = await Promise.allSettled([
      probe('/v1/frontend/readiness').then(readMultiServiceReadiness),
      probe('/health/live').then((v) => { if (record(v).status !== 'ok') return invalidResponse(); return true; }),
      probe('/health/ready').then((v) => { const r = record(v); return r.status === 'ready' && (r.failing === undefined || array(r.failing).length === 0); }),
      skipProtected ? Promise.resolve(null) : probe(postsPath, core ? { limit: 1 } : { page: 1, limit: 1 }).then((v) => {
        const r = record(v);
        if (core) { array(r.items); return 'Core'; }
        string(r.instance_id); array(r.posts); return label(r.instance_id);
      }),
      skipProtected ? Promise.resolve(null) : probe('/v1/system/health'),
      skipProtected ? Promise.resolve(null) : probe('/v1/system/ai').then(readAI),
      probe('/v1/frontend/diagnostics').then((v) => { const r = record(v); const endpoint = typeof r.backend_endpoint === 'string' ? r.backend_endpoint : ''; return endpoint && validEndpoint(endpoint) ? endpoint : '—'; }),
      skipProtected ? Promise.resolve(null) : probe('/v1/system/messaging').then(mapMessagingOverview),
      core ? probe('/core/v1/readiness').then(v => {
        const body = record(v);
        const available = bool(body.ingestion);
        // A legacy false only means not ready. Never hide an outage behind an inferred opt-out.
        if (body.ingestion_enabled !== undefined && !bool(body.ingestion_enabled)) {
          if (available) return invalidResponse();
          return 'disabled' as const;
        }
        return available;
      }) : null,
    ]);
    const peerServices = bffReadiness.status === 'fulfilled' ? bffReadiness.value : [];
    const anyPeerAlive = peerServices.some((s) => s.state === 'online' || s.state === 'degraded');
    if (!anyPeerAlive && live.status === 'rejected' && ready.status === 'rejected' && (skipProtected || (booru.status === 'rejected' && health.status === 'rejected' && ai.status === 'rejected'))) {
      throw new HealthProbeError(safeError(live.reason), [...observations.values()]);
    }
    const aiResult = !skipProtected && ai.status === 'fulfilled' ? ai.value : null;
    let roles: ReturnType<typeof readRoles> | null = null;
    if (!skipProtected && health.status === 'fulfilled' && health.value !== null) {
      try { roles = readRoles(health.value, aiResult?.enabled === true, deployment); } catch { /* malformed health remains unobserved */ }
    }
    const isReady = ready.status === 'fulfilled' && ready.value;
    const processingOffline = live.status === 'rejected' && ready.status === 'rejected';
    // Core readiness covers its configured workers and sockets, not signature freshness.
    const gate = ingestion.status === 'fulfilled' ? ingestion.value : null;
    const nativeIngestion: ServiceHealth = {
      id: 'scanner', state: gate === 'disabled' ? 'disabled' : gate === true ? 'online' : gate === false ? 'degraded' : 'unknown',
      reason: gate === 'disabled' ? 'core_ingestion_disabled' : gate === true ? 'core_ingestion_ready' : gate === false ? 'core_ingestion_not_ready' : 'core_ingestion_unobserved',
      details: details('/core/v1/readiness', [{ label: 'Source', value: 'Core ingestion readiness · not a file scan' }]),
    };
    const processingService: ServiceHealth = {
      id: 'processing',
      state: isReady ? 'online' : processingOffline ? 'offline' : 'degraded',
      reason: isReady ? 'readiness_observed' : reason('readiness', ready),
      details: details('/health/live · /health/ready', [{ label: 'Gateway upstream', value: diag.status === 'fulfilled' ? diag.value : '未取得（需要本機管理監控憑證）' }]),
    };
    const loginDetail = (path: string): HealthDetail[] => details(path, [{ label: '存取條件', value: '登入後可檢查此保護端點' }]);
    const booruService: ServiceHealth = skipProtected
      ? { id: 'booru', state: 'unknown', reason: 'login_required', details: loginDetail(postsPath) }
      : { id: 'booru', state: booru.status === 'fulfilled' && booru.value ? 'online' : 'unknown', reason: booru.status === 'fulfilled' && booru.value ? 'read_observed' : reason('booru', booru), details: details(postsPath, booru.status === 'fulfilled' && booru.value ? [{ label: 'Instance', value: booru.value }, { label: 'Booru endpoint', value: 'Not exposed by the backend contract' }] : []) };
    const scannerService: ServiceHealth = core
      ? nativeIngestion
      : skipProtected
        ? { id: 'scanner', state: 'unknown', reason: 'login_required', details: loginDetail('/v1/system/health') }
        : roles?.scanner ?? { id: 'scanner', state: 'unknown', reason: reason('health', health), details: details('/v1/system/health') };
    const workersService: ServiceHealth = skipProtected
      ? { id: 'workers', state: 'unknown', reason: 'login_required', details: loginDetail('/v1/system/health') }
      : roles?.workers ?? { id: 'workers', state: 'unknown', reason: reason('health', health), details: details('/v1/system/health') };
    const aiService: ServiceHealth = skipProtected
      ? { id: 'ai', state: 'unknown', reason: 'login_required', details: loginDetail('/v1/system/ai') }
      : aiResult?.service ?? { id: 'ai', state: 'unknown', reason: reason('ai_status', ai), details: details('/v1/system/ai') };
    const services: ServiceHealth[] = [
      ...peerServices,
      processingService,
      booruService,
      scannerService,
      workersService,
      aiService,
    ];
    const publicServices: ServiceHealth[] = [...peerServices, processingService, ...(core ? [nativeIngestion] : [])];
    const state = skipProtected
      ? (publicServices.every((s) => s.state === 'online' || s.state === 'disabled') ? 'online' : 'degraded')
      : (services.every((s) => s.state === 'online' || s.state === 'disabled') && roles?.status === 'ok' ? 'online' : 'degraded');
    return {
      state,
      services,
      probes: [...observations.values()],
      observedAt: new Date().toISOString(),
      aiPlanAvailable: aiResult?.aiPlanAvailable ?? null,
      uploadPlans: aiResult?.uploadPlans ?? null,
      messaging: skipProtected
        ? { data: null, error: 'login_required' }
        : messaging.status === 'fulfilled' && messaging.value !== null
          ? { data: messaging.value, error: null }
          : { data: null, error: messaging.status === 'rejected' ? failure(messaging.reason) : 'unknown' },
    };
  } };
}
