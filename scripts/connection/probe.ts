import http from 'node:http';
import { connectUpstream } from '../gateway.ts';
import type { Profile } from './model.ts';

export type ProbeResult = 'accepted' | 'denied' | 'unavailable' | 'invalid_response' | 'not_configured';
function probe(url: URL, route: string, token: string | null, health = false): Promise<ProbeResult> {
  return new Promise(resolve => {
    let settled = false;
    const finish = (value: ProbeResult) => { if (!settled) { settled = true; clearTimeout(timer); resolve(value); } };
    const request = http.get({ hostname: url.hostname, port: url.port || 80, path: route, headers: { Accept: 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, agent: false }, response => {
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
    });
    const timer = setTimeout(() => { finish('unavailable'); request.destroy(); }, 5000);
    request.on('error', () => finish('unavailable'));
  });
}
/** Read-only, explicitly requested endpoint observations. No response payload reaches the UI. */
export async function testConnection(profile: Profile, port: number) {
  let url: URL;
  try { url = connectUpstream(profile.url, port); }
  catch { return { health: 'unavailable' as const, client: 'unavailable' as const, admin: profile.adminToken ? 'unavailable' as const : 'not_configured' as const }; }
  const [health, client, admin] = await Promise.all([
    probe(url, '/health/live', null, true),
    probe(url, '/v1/jobs?limit=1', profile.clientToken),
    profile.adminToken ? probe(url, '/v1/workers', profile.adminToken) : Promise.resolve<ProbeResult>('not_configured'),
  ]);
  return { health, client, admin };
}
