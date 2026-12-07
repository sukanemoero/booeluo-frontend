import type { HttpClient } from '../../infrastructure/http/client.ts';
import { array, integer, invalidResponse, record, string } from '../../infrastructure/http/client.ts';
import type { ServiceHealth, SystemAPI } from './contract.ts';

export function createLiveSystemAPI(http: HttpClient): SystemAPI {
  return { async readHealth(context) {
    const live = record(await http.get('/health/live', undefined, context));
    if (live.status !== 'ok') return invalidResponse();
    const [ready, booru, health] = await Promise.allSettled([
      http.get('/health/ready', undefined, context).then((value) => {
        const r = record(value); return r.status === 'ready' && (r.failing === undefined || array(r.failing).length === 0);
      }),
      http.get('/v1/booru/posts', { page: 1, limit: 1 }, context).then((value) => {
        const r = record(value); string(r.instance_id); array(r.posts); return true;
      }),
      http.get('/v1/system/health', undefined, context).then((value) => {
        const r = record(value);
        if (r.status !== 'ok' && r.status !== 'degraded' && r.status !== 'failing') return invalidResponse();
        const workers = array(r.roles).map(record).filter((role) => string(role.role).startsWith('worker-'));
        const active = workers.filter((role) => array(role.instances).length > 0);
        const allReady = active.length > 0 && active.every((role) => role.status === 'ok' && integer(role.ready_instances) > 0);
        return { status: r.status, workers: active.length === 0 ? 'unknown' as const : allReady ? 'online' as const : 'degraded' as const };
      }),
    ]);
    const isReady = ready.status === 'fulfilled' && ready.value;
    const booruOK = booru.status === 'fulfilled' && booru.value;
    const services: ServiceHealth[] = [
      { id: 'processing', state: isReady ? 'online' : 'degraded', reason: isReady ? 'readiness_observed' : 'readiness_not_confirmed' },
      { id: 'booru', state: booruOK ? 'online' : 'unknown', reason: booruOK ? 'read_observed' : 'read_not_confirmed' },
      { id: 'scanner', state: 'unknown', reason: 'not_probed' },
      { id: 'workers', state: health.status === 'fulfilled' ? health.value.workers : 'unknown', reason: health.status === 'fulfilled' ? 'heartbeat_observed' : 'admin_health_not_available' },
      { id: 'ai', state: 'unknown', reason: 'not_probed' },
    ];
    return { state: isReady && booruOK && (health.status !== 'fulfilled' || health.value.status === 'ok') ? 'online' : 'degraded', services, observedAt: new Date().toISOString() };
  } };
}
