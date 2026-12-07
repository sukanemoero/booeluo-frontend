import http from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';

type Access = 'public' | 'client' | 'admin';
type Route = { access: Access; media: boolean };
const post = '[1-9][0-9]{0,15}';
const uuid = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const mediaPath = new RegExp('^/v1/(?:booru/posts/' + post + '|assets/' + uuid + ')/media/(?:original|sample|preview)$');
const clientPaths = new RegExp('^/v1/(?:booru(?:/posts(?:/' + post + ')?|/tags|/pools(?:/' + post + ')?)?|assets/' + uuid + '(?:/observations|/snapshot)?|jobs(?:/' + uuid + ')?|search/spaces|search/sets/' + uuid + ')$');
/** Explicit, read-only MVP routes; arbitrary upstream paths are never proxied. */
export function classifyGatewayRoute(method: string, pathname: string): Route | null {
  if (method !== 'GET' && method !== 'HEAD') return null;
  if (pathname === '/health/live' || pathname === '/health/ready') return { access: 'public', media: false };
  if (pathname === '/v1/system/health' || pathname === '/v1/workers') return { access: 'admin', media: false };
  if (mediaPath.test(pathname)) return { access: 'client', media: true };
  if (clientPaths.test(pathname)) return { access: 'client', media: false };
  return null;
}
export function isLocalRequest(headers: IncomingMessage['headers'], port: number): boolean {
  const host = '127.0.0.1:' + port;
  if (headers.host !== host) return false;
  if (headers.origin !== undefined && headers.origin !== 'http://' + host) return false;
  const site = headers['sec-fetch-site'];
  return site === undefined || site === 'same-origin' || site === 'none';
}
export function parseUpstream(value: string, frontendPort: number): URL {
  if (!/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}\/?$/.test(value))
    throw new Error('BOOELUO_API_URL must be an explicit loopback HTTP address and port.');
  const target = new URL(value);
  const port = Number(target.port || '80');
  if (port < 1 || port > 65535 || port === frontendPort)
    throw new Error('Invalid or self-referencing backend port.');
  return target;
}
function tokenFile(value: string | undefined, root: string, required: boolean): string | null {
  if (!value && !required) return null;
  try {
    if (!value || !path.isAbsolute(value)) throw new Error();
    const st = lstatSync(value);
    if (!st.isFile() || st.isSymbolicLink() || st.size > 1026) throw new Error();
    const rel = path.relative(realpathSync(root), realpathSync(value));
    if (rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel))) throw new Error();
    const token = readFileSync(value, 'utf8').trim();
    if (!/^[\x21-\x7e]{1,1024}$/.test(token)) throw new Error();
    return token;
  } catch {
    throw new Error('A configured API token file is missing or unsafe; use an absolute regular file outside the frontend checkout.');
  }
}
function fail(res: ServerResponse, status: number, code: string) {
  if (res.headersSent) { res.destroy(); return; }
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'", 'Referrer-Policy': 'no-referrer' });
  res.end(JSON.stringify({ error: { code, message: 'Local gateway request rejected or unavailable.' } }));
}
/** Fixed upstream, server-side credentials, no redirects, cookies or generic forwarding. */
export function createLocalGateway(port: number, root: string, env: NodeJS.ProcessEnv = process.env) {
  const target = parseUpstream(env.BOOELUO_API_URL ?? '', port);
  const client = tokenFile(env.BOOELUO_API_CLIENT_TOKEN_FILE, root, true);
  const admin = tokenFile(env.BOOELUO_API_ADMIN_TOKEN_FILE, root, false);
  return (req: IncomingMessage, res: ServerResponse): boolean => {
    const raw = req.url ?? '';
    if (!/^\/(?:v1|health)(?:\/|\?|$)/.test(raw)) return false;
    if (!isLocalRequest(req.headers, port)) { fail(res, 403, 'origin_not_allowed'); return true; }
    if (raw.length > 8192 || /[\u0000-\u0020\u007f\\#]/.test(raw)) { fail(res, 400, 'invalid_path'); return true; }
    const pathname = raw.split('?')[0] ?? '';
    const route = classifyGatewayRoute(req.method ?? '', pathname);
    if (!route) { fail(res, 404, 'gateway_route_not_allowed'); return true; }
    if (req.headers['transfer-encoding'] || (req.headers['content-length'] !== undefined && req.headers['content-length'] !== '0')) { fail(res, 400, 'unexpected_body'); return true; }
    const token = route.access === 'admin' ? admin : route.access === 'client' ? client : null;
    if (route.access !== 'public' && !token) { fail(res, 403, 'gateway_credential_unavailable'); return true; }
    const headers: Record<string, string> = { Accept: route.media ? 'image/png,image/jpeg,image/gif,image/webp' : 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    const upstream = http.request({ hostname: target.hostname, port: target.port || 80, method: req.method, path: raw, headers, timeout: 25000 }, (reply) => {
      const status = reply.statusCode ?? 502;
      const type = (reply.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
      const allowedType = route.media && status < 400 ? /^image\/(?:png|jpeg|gif|webp)$/.test(type) : type === 'application/json';
      if (status < 200 || (status >= 300 && status < 400) || !allowedType) {
        reply.destroy(); fail(res, 502, 'invalid_upstream_response'); return;
      }
      res.writeHead(status, {
        'Content-Type': type,
        'Cache-Control': route.media && status < 400 ? 'private, no-cache' : 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'",
        'Referrer-Policy': 'no-referrer',
        ...(typeof reply.headers['content-length'] === 'string' ? { 'Content-Length': reply.headers['content-length'] } : {}),
      });
      reply.on('error', () => res.destroy());
      reply.pipe(res);
    });
    upstream.on('timeout', () => { fail(res, 504, 'timeout'); upstream.destroy(); });
    upstream.on('error', () => { if (!res.writableEnded) fail(res, 502, 'backend_unavailable'); });
    res.on('close', () => upstream.destroy());
    upstream.end();
    return true;
  };
}
