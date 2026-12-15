import { managedAIResponse } from './managed-ai-response.ts';
import http from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { classifyGatewayRoute, isLocalRequest, isTrustedGatewayPeer, bodyPolicy } from './gateway-policy.ts';
export { classifyGatewayRoute, isLocalRequest } from './gateway-policy.ts';
export function parseUpstream(value: string, frontendPort: number): URL {
  // A container may store exactly the reviewed API alias, never an
  // arbitrary DNS name or URL. Legacy numeric loopback remains decodable
  // for non-destructive migrations, but cannot be contacted in a container.
  if (value === 'http://booeluo-api:8080') return new URL(value);
  if (!/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}\/?$/.test(value)) throw new Error('Live Mode requires backend.url or BOOELUO_API_URL: an explicit loopback HTTP address and port.');
  const target = new URL(value);
  const port = Number(target.port || '80');
  if (port < 1 || port > 65535 || port === frontendPort) throw new Error('Invalid or self-referencing backend port.');
  return target;
}
/** Fixed, deployment-selected transport policy. Never route a migrated
 * host-loopback credential to a service in the container namespace. */
export function connectUpstream(value: string, port: number): URL {
  const target = parseUpstream(value, port);
  if (process.env.BOOELUO_GATEWAY_CONTAINER === '1') {
    if (process.env.BOOELUO_GATEWAY_BACKEND_ENABLED !== '1' || target.hostname !== 'booeluo-api' || target.port !== '8080') throw new Error('Connect the dedicated backend API network and select http://booeluo-api:8080.');
  } else if (target.hostname !== '127.0.0.1') throw new Error('Host mode requires numeric loopback.');
  return target;
}
function withinCheckout(root: string, file: string): boolean {
  const rel = path.relative(root, file);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}
function tokenFile(value: string | undefined, root: string, required: boolean, field: string): string | null {
  if (!value && !required) return null;
  try {
    if (!value || !value.trim() || value.length > 1024 || /[\u0000-\u001f\u007f]/.test(value)) throw new Error();
    // Resolve relative paths from the checkout, not the caller's CWD.
    const file = path.resolve(root, value);
    if (withinCheckout(path.resolve(root), file)) throw new Error();
    const st = lstatSync(file);
    if (!st.isFile() || st.isSymbolicLink() || st.size > 1026) throw new Error();
    if (withinCheckout(realpathSync(root), realpathSync(file))) throw new Error();
    const token = readFileSync(file, 'utf8').trim();
    if (!/^[\x21-\x7e]{1,1024}$/.test(token)) throw new Error();
    return token;
  } catch { throw new Error(`${field}: missing or unsafe API token file; use a regular file outside the frontend checkout (absolute or checkout-relative path).`); }
}
const jsonHeaders = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'", 'Referrer-Policy': 'no-referrer' };
function fail(res: ServerResponse, status: number, code: string) {
  if (res.headersSent) { res.destroy(); return; }
  res.writeHead(status, jsonHeaders);
  res.end(JSON.stringify({ error: { code, message: 'Local gateway request rejected or unavailable.' } }));
}
export type LocalConnection = { url: string; clientToken: string; adminToken: string | null };
export function readLegacyConnection(port: number, root: string, env: NodeJS.ProcessEnv): LocalConnection {
  const target = connectUpstream(env.BOOELUO_API_URL ?? '', port);
  const client = tokenFile(env.BOOELUO_API_CLIENT_TOKEN_FILE, root, true, 'backend.clientTokenFile / BOOELUO_API_CLIENT_TOKEN_FILE');
  const admin = tokenFile(env.BOOELUO_API_ADMIN_TOKEN_FILE, root, false, 'backend.adminTokenFile / BOOELUO_API_ADMIN_TOKEN_FILE');
  if (!client) throw new Error('Client token required.');
  return { url: 'http://' + target.hostname + ':' + (target.port || '80'), clientToken: client, adminToken: admin };
}
/** Fixed upstream, server-side credentials, no redirects, cookies or generic forwarding. */
export function createLocalGateway(port: number, root: string, env: NodeJS.ProcessEnv = process.env, connection?: LocalConnection) {
  const selected = connection ?? readLegacyConnection(port, root, env);
  const target = connectUpstream(selected.url, port);
  const client = selected.clientToken;
  const admin = selected.adminToken;
  const adminWriteFlag = env.BOOELUO_WEB_ADMIN_WRITES;
  if (adminWriteFlag !== undefined && adminWriteFlag !== '0' && adminWriteFlag !== '1') throw new Error('BOOELUO_WEB_ADMIN_WRITES must be 0 or 1.');
  const adminWrites = adminWriteFlag === '1' && admin !== null;
  return (req: IncomingMessage, res: ServerResponse): boolean => {
    const raw = req.url ?? '';
    if (!/^\/(?:v1|health)(?:\/|\?|$)/.test(raw)) return false;
    if (!isTrustedGatewayPeer(req) || !isLocalRequest(req.headers, port, req.method ?? '')) { fail(res, 403, 'origin_not_allowed'); return true; }
    if (raw.length > 8192 || /[\u0000-\u0020\u007f\\#]/.test(raw)) { fail(res, 400, 'invalid_path'); return true; }
    const pathname = raw.split('?')[0] ?? '';
    const route = classifyGatewayRoute(req.method ?? '', pathname);
    if (!route) { fail(res, 404, 'gateway_route_not_allowed'); return true; }
    if ((route.access === 'admin' || route.operation === 'post-soft-delete' || route.operation === 'deletion-intent') && req.method !== 'GET' && req.method !== 'HEAD' && (!adminWrites || !isTrustedGatewayPeer(req))) { fail(res,403,'admin_writes_disabled'); return true; }
    const body = bodyPolicy(route, req.headers, raw.includes('?') ? raw.slice(raw.indexOf('?') + 1) : '');
    if (!body.ok) { fail(res, body.status, body.code); return true; }
    const token = route.access === 'admin' ? admin : route.access === 'client' ? client : null;
    if (route.access !== 'public' && !token) { fail(res, 403, 'gateway_credential_unavailable'); return true; }
    // Only the configured loopback address, never token values, token paths,
    // provider URLs, or arbitrary configuration. This is a local workspace
    // diagnostic, not an authenticated multi-user admin console.
    if (pathname === '/v1/frontend/diagnostics') {
      if (raw !== pathname) { fail(res, 400, 'invalid_path'); return true; }
      res.writeHead(200, jsonHeaders);
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ backend_endpoint: 'http://' + target.hostname + ':' + (target.port || '80'), admin_writes_enabled: adminWrites }));
      return true;
    }
    const headers: Record<string, string> = { ...body.headers, Accept: route.response === 'media' ? 'image/png,image/jpeg,image/gif,image/webp' : route.response === 'events' ? 'text/event-stream' : 'application/json' };
    if (route.response === 'events' && typeof req.headers['last-event-id'] === 'string' && /^\d{1,16}$/.test(req.headers['last-event-id'])) headers['Last-Event-ID'] = req.headers['last-event-id'];
    if (token) headers.Authorization = 'Bearer ' + token;
    const upstream = http.request({ hostname: target.hostname, port: target.port || 80, method: req.method, path: raw, headers, timeout: route.response === 'events' ? 90000 : route.body === 'upload' ? 180000 : 30000 }, (reply) => {
      const status = reply.statusCode ?? 502;
      if(route.managedAI&&status===204&&route.managedAI.response==='empty'){
        reply.resume();res.writeHead(204,{'Cache-Control':'no-store'});res.end();return;
      }
      const type = (reply.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
      const allowedType = status < 400 && route.response === 'media' ? /^image\/(?:png|jpeg|gif|webp)$/.test(type) : status < 400 && route.response === 'events' ? type === 'text/event-stream' : type === 'application/json';
      if (status < 200 || (status >= 300 && status < 400) || !allowedType) { reply.destroy(); fail(res, 502, 'invalid_upstream_response'); return; }
      if(route.managedAI){managedAIResponse(reply,res,route.managedAI.response,[client,admin]);return;}
      res.writeHead(status, {
        'Content-Type': type,
        'Cache-Control': route.response === 'media' && status < 400 ? 'private, no-cache' : 'no-store',
        'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'", 'Referrer-Policy': 'no-referrer',
        ...(typeof reply.headers['content-length'] === 'string' ? { 'Content-Length': reply.headers['content-length'] } : {}),
      });
      if (route.response === 'events') res.flushHeaders();
      reply.on('error', () => res.destroy());
      reply.pipe(res);
    });
    upstream.on('timeout', () => { fail(res, 504, 'timeout'); upstream.destroy(); });
    upstream.on('error', () => { if (!res.writableEnded) fail(res, 502, 'backend_unavailable'); });
    res.on('close', () => upstream.destroy());
    req.on('aborted', () => upstream.destroy());
    if (route.body === 'none') upstream.end(); else req.pipe(upstream);
    return true;
  };
}
