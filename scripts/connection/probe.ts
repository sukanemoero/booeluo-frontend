import { authorizeEndpoint, EndpointError } from '../../packages/transport/endpoint.ts';
import { requestBackend, type TransportStage, type TransportCheck } from '../../packages/transport/http.ts';
import type { Profile } from './model.ts';

export type ProbeResult = 'accepted' | 'denied' | 'unavailable' | 'invalid_response' | 'not_configured' | 'not_checked';
type Diagnostics = Record<TransportStage, TransportCheck>;
function probe(url: URL, ca: string | null, route: string, token: string | null, health = false, diagnostics?: Diagnostics): Promise<ProbeResult> {
  return new Promise(resolve => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (value: ProbeResult) => { if (!settled) { settled = true; if (timer) clearTimeout(timer); resolve(value); } };
    const request = requestBackend(url, ca, { method: 'GET', path: route, headers: { Accept: 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) } }, response => {
      const status = response.statusCode;
      if (status === 401 || status === 403) { finish('denied'); response.destroy(); return; }
      if (status !== 200 || response.headers['content-type']?.split(';')[0]?.trim() !== 'application/json') { finish('invalid_response'); response.destroy(); return; }
      let size = 0;
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => { size += chunk.byteLength; if (size > 524288) { finish('invalid_response'); response.destroy(); } else chunks.push(chunk); });
      response.on('end', () => {
        try {
          const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          if (!value || typeof value !== 'object' || Array.isArray(value) || (health && (value as Record<string, unknown>).status !== 'ok')) finish('invalid_response');
          else finish('accepted');
        } catch { finish('invalid_response'); }
      });
      response.on('error', () => finish('unavailable'));
      response.on('aborted', () => finish('unavailable'));
    }, (stage, result) => { if (diagnostics && !settled) diagnostics[stage] = result; });
    timer = setTimeout(() => { request.destroy(new EndpointError('endpoint_probe_timeout')); }, 6000);
    request.on('error', () => finish('unavailable'));
    request.end();
  });
}
/** No credential probe until the public health contract succeeds. All
 * subsequent requests revalidate DNS and TLS using the same transport. */
export async function testConnection(profile: Profile, port: number) {
  const diagnostics: Diagnostics = { policy: 'not_checked', dns: 'not_checked', tcp: 'not_checked', tls: 'not_checked' };
  let url: URL;
  try { url = authorizeEndpoint(profile.url, port); }
  catch (error) {
    diagnostics.policy = 'denied';
    return { health: 'not_checked' as const, client: 'not_checked' as const, admin: profile.adminToken ? 'not_checked' as const : 'not_configured' as const, diagnostics, reason: error instanceof EndpointError ? error.code : 'invalid_backend_endpoint' };
  }
  const health = await probe(url, profile.caPem ?? null, '/health/live', null, true, diagnostics).catch(() => 'unavailable' as const);
  if (health !== 'accepted') return { health, client: 'not_checked' as const, admin: profile.adminToken ? 'not_checked' as const : 'not_configured' as const, diagnostics, reason: diagnostics.policy === 'denied' ? 'endpoint_address_blocked' : diagnostics.dns === 'unavailable' ? 'endpoint_dns_unavailable' : diagnostics.tcp !== 'accepted' ? 'endpoint_tcp_unavailable' : diagnostics.tls === 'denied' || diagnostics.tls === 'unavailable' ? 'endpoint_tls_unavailable' : 'endpoint_health_unavailable' };
  const [client, admin] = await Promise.all([
    probe(url, profile.caPem ?? null, '/v1/jobs?limit=1', profile.clientToken).catch(() => 'unavailable' as const),
    profile.adminToken ? probe(url, profile.caPem ?? null, '/v1/workers', profile.adminToken).catch(() => 'unavailable' as const) : Promise.resolve<ProbeResult>('not_configured'),
  ]);
  return { health, client, admin, diagnostics, reason: null };
}
