import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { existsSync, lstatSync, readFileSync, realpathSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { isTrustedGatewayPeer } from '../../scripts/gateway-policy.ts';
process.umask(0o077);
import { createFrontendRuntime } from '../../scripts/connection/runtime.ts';
import { forbiddenPath, isAppPath, safePath, staticHeaders } from '../../scripts/http-policy.ts';
import { loadLaunch, readLaunchConfig, ROOT } from '../../scripts/launch.ts';
import { parseConfig } from '../../src/app/config.ts';
import { connectionFailure } from '../../scripts/connection/manager.ts';

const mode = process.env.BOOELUO_DEPLOY_MODE;
if (mode !== 'live' && mode !== 'offline') throw new Error('Select live or offline.');
if (process.env.BOOELUO_GATEWAY_CONTAINER !== '1') throw new Error('Use the container gateway launcher.');
const integrated = process.env.BOOELUO_INTEGRATED_MODE === '1';
const settings = loadLaunch();
const live = mode === 'live';
const { config, gatewayEnv } = readLaunchConfig(settings, ROOT, process.env, live);
if (gatewayEnv.BOOELUO_API_URL || gatewayEnv.BOOELUO_API_CLIENT_TOKEN_FILE || gatewayEnv.BOOELUO_API_ADMIN_TOKEN_FILE) throw new Error('Container mode uses the multi-service BFF or encrypted connection manager, not legacy token files.');
const multiServiceConfigured = !!(gatewayEnv.BOOELUO_CORE_URL || gatewayEnv.BOOELUO_SECURITY_ISSUER || gatewayEnv.BOOELUO_BACKEND_URL);
if (live && !multiServiceConfigured && (process.env.BOOELUO_WEB_VAULT_KEY_PROVIDER !== 'secret-file' || !process.env.BOOELUO_WEB_VAULT_DIR || !process.env.BOOELUO_WEB_VAULT_IDENTITY_FILE)) {
  throw new Error('Run the explicit vault initializer before standalone Live Mode, or configure multi-service BFF endpoints.');
}
const initialRoute = live && !multiServiceConfigured ? '/system' : config.app.initialRoute;
const runtime = createFrontendRuntime(parseConfig({ ...config, app: { ...config.app, initialRoute } }), Number(settings.BOOELUO_WEB_HOST_PORT), ROOT, gatewayEnv);
const staticDir = integrated ? path.resolve(ROOT, process.env.BOOELUO_STATIC_DIR || 'dist') : null;
const hasStaticBundle = !!staticDir && existsSync(path.join(staticDir, 'index.html'));
const mimeTypes: Readonly<Record<string, string>> = {
  '.txt': 'text/plain; charset=utf-8', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2',
};

function serveStaticAsset(req: http.IncomingMessage, res: http.ServerResponse): boolean {
  if (!staticDir || !hasStaticBundle) return false;
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD', ...staticHeaders }); res.end(); return true; }
  const pathname = safePath(req.url ?? '/');
  if (!pathname || forbiddenPath(pathname)) { res.writeHead(404, { 'Content-Type': 'text/plain', ...staticHeaders }); res.end('Not found'); return true; }
  const app = isAppPath(pathname);
  const asset = /^\/assets\/[a-zA-Z0-9_.-]+\.(?:js|css|svg|png|webp|woff2)$/.test(pathname);
  const favicon = pathname === '/favicon.svg';
  const license = pathname === '/LICENSE.txt' || pathname === '/THIRD_PARTY_LICENSES.txt';
  if (!app && !asset && !favicon && !license) return false;
  const file = path.join(staticDir, app ? 'index.html' : pathname.slice(1));
  try {
    const bytes = readFileSync(file);
    const ext = path.extname(file);
    res.writeHead(200, {
      ...staticHeaders,
      'Content-Type': mimeTypes[ext] ?? 'application/octet-stream',
      'Cache-Control': asset ? 'public, max-age=31536000, immutable' : 'no-store',
      'Content-Length': bytes.byteLength,
    });
    res.end(req.method === 'HEAD' ? undefined : bytes);
    return true;
  } catch { return false; }
}

const listenMode = process.env.BOOELUO_BFF_LISTEN_MODE?.trim() || 'socket';
if (listenMode !== 'socket' && listenMode !== 'https') throw new Error('BOOELUO_BFF_LISTEN_MODE must be socket or https.');
const listenTcpHost = listenMode === 'https'
  ? (process.env.BOOELUO_BFF_LISTEN_HOST?.trim() || '0.0.0.0')
  : (process.env.BOOELUO_GATEWAY_LISTEN_HOST?.trim() || null);
const listenTcpPort = listenMode === 'https'
  ? (process.env.BOOELUO_BFF_LISTEN_PORT?.trim() || '18446')
  : (process.env.BOOELUO_GATEWAY_LISTEN_PORT?.trim() || null);
if (listenTcpHost && listenTcpHost !== '127.0.0.1' && listenTcpHost !== '::1' && !(listenMode === 'https' && listenTcpHost === '0.0.0.0')) {
  throw new Error('Gateway TCP listener is restricted to loopback (127.0.0.1 or ::1) or container 0.0.0.0 in https mode (host port must bind 127.0.0.1).');
}
const requestHandler = (req: http.IncomingMessage, res: http.ServerResponse) => {
  const peerAllowed = listenMode === 'https'
    ? true
    : (listenTcpHost ? ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '') : isTrustedGatewayPeer(req));
  if (!peerAllowed) { connectionFailure(res, 403, 'origin_not_allowed'); return; }
  if (runtime.handle(req, res)) return;
  if ((req.url === '/runtime-config.json' || req.url === '/healthz') && (req.method === 'GET' || req.method === 'HEAD')) {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify(req.url === '/healthz' ? { status: 'ok', scope: listenMode === 'https' ? 'gateway-https-standalone' : 'gateway-http-only' } : runtime.config));
    return;
  }
  if (serveStaticAsset(req, res)) return;
  connectionFailure(res, 404, 'gateway_route_not_allowed');
};
let server: http.Server | https.Server;
if (listenMode === 'https') {
  const certFile = process.env.BOOELUO_BFF_TLS_CERT_FILE?.trim();
  const keyFile = process.env.BOOELUO_BFF_TLS_KEY_FILE?.trim();
  if (!certFile || !keyFile) throw new Error('BOOELUO_BFF_TLS_CERT_FILE and BOOELUO_BFF_TLS_KEY_FILE are required in https listen mode.');
  server = https.createServer({
    minVersion: 'TLSv1.2',
    cert: readFileSync(certFile),
    key: readFileSync(keyFile),
    requestTimeout: 180000,
    headersTimeout: 10000,
  }, requestHandler);
} else {
  server = http.createServer({ requestTimeout: 180000, headersTimeout: 10000 }, requestHandler);
}
server.on('error', () => { runtime.close(); process.exitCode = 1; console.error('Gateway listener failed.'); });
const socket = process.env.BOOELUO_GATEWAY_SOCKET?.trim() || '/run/booeluo-gateway/gateway.sock';
const dir = path.dirname(socket);
async function prepareSocket(): Promise<void> {
  const st = lstatSync(dir);
  if (!st.isDirectory() || st.uid !== process.getuid?.() || (st.mode & 0o077) !== 0 || realpathSync(dir) !== dir) throw new Error('Gateway socket directory must be owner-private.');
  let old;
  try { old = lstatSync(socket); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return; throw error; }
  if (!old.isSocket() || old.uid !== process.getuid?.()) throw new Error('Unsafe gateway socket path.');
  // Only remove the exact stale socket after the OS refuses a connection.
  const stale = await new Promise<boolean>((resolve) => {
    const probe = net.createConnection(socket);
    const timer = setTimeout(() => { probe.destroy(); resolve(false); }, 1000);
    const finish = (value: boolean) => { clearTimeout(timer); probe.destroy(); resolve(value); };
    probe.once('connect', () => finish(false));
    probe.once('error', (error: NodeJS.ErrnoException) => finish(error.code === 'ECONNREFUSED'));
  });
  const now = lstatSync(socket);
  if (!stale || now.dev !== old.dev || now.ino !== old.ino) throw new Error('Another gateway owns the socket.');
  unlinkSync(socket);
}
try {
  if (listenTcpHost && listenTcpPort) {
    if (!/^[1-9][0-9]{3,4}$/.test(listenTcpPort) || Number(listenTcpPort) < 1024 || Number(listenTcpPort) > 65535) throw new Error('Invalid BOOELUO_GATEWAY_LISTEN_PORT.');
    server.listen(Number(listenTcpPort), listenTcpHost, () => console.log(`Gateway ready on loopback ${listenTcpHost}:${listenTcpPort}; mode=${mode}; integrated=${integrated}`));
  } else {
    await prepareSocket();
    server.listen(socket, () => console.log(`Gateway ready on private Unix socket; mode=${mode}; integrated=${integrated}`));
  }
} catch (error) { runtime.close(); throw error; }
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  server.close(() => runtime.close());
  server.closeAllConnections();
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
