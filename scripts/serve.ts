import http from 'node:http';
import { createFrontendRuntime } from './connection/runtime.ts';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { loadLaunch, parseLaunchArgs, readLaunchConfig, ROOT } from './launch.ts';
import { forbiddenPath, isAppPath, safePath, staticHeaders } from './http-policy.ts';
import { isAllowedFrontendHost } from './gateway-policy.ts';
async function main() {
  const launch = loadLaunch();
  const { config, gatewayEnv } = readLaunchConfig(launch, ROOT, process.env, parseLaunchArgs(process.argv.slice(2)));
  if (config.dataSource.mode === 'live' && launch.BOOELUO_WEB_BIND_HOST !== '127.0.0.1') throw new Error('Native Live Mode remains loopback-only; use the Compose Web/Gateway for trusted-network access.');
  const runtime = createFrontendRuntime(config, Number(launch.BOOELUO_WEB_HOST_PORT), ROOT, gatewayEnv);
  const dist = path.join(ROOT, 'dist');
  if (!existsSync(path.join(dist, 'index.html'))) throw new Error('Build the frontend before running preview.');
  const server = http.createServer((request, response) => {
    if (!isAllowedFrontendHost(request.headers.host, Number(launch.BOOELUO_WEB_HOST_PORT), launch.BOOELUO_WEB_PUBLIC_HOST)) { response.writeHead(403); response.end('Host not allowed'); return; }
    if (runtime.handle(request, response)) return;
    for (const [key, value] of Object.entries(staticHeaders)) response.setHeader(key, value);
    response.setHeader('Cache-Control', 'no-store');
    if (request.method !== 'GET' && request.method !== 'HEAD') { response.writeHead(405, { Allow: 'GET, HEAD' }); response.end(); return; }
    const pathname = safePath(request.url ?? '/');
    if (!pathname || forbiddenPath(pathname)) { response.writeHead(404, { 'Content-Type': 'text/plain' }); response.end('Not found'); return; }
    if (pathname === '/runtime-config.json' || pathname === '/healthz') {
      response.setHeader('Content-Type', 'application/json; charset=utf-8');
      response.end(request.method === 'HEAD' ? undefined : JSON.stringify(pathname === '/runtime-config.json' ? runtime.config : { status: 'ok', scope: 'frontend-http-only' }));
      return;
    }
    const app = isAppPath(pathname);
    const asset = /^\/assets\/[a-zA-Z0-9_.-]+\.(?:js|css|svg|png|webp|woff2)$/.test(pathname);
    const favicon = pathname === '/favicon.svg';
    const license = pathname === '/LICENSE.txt' || pathname === '/THIRD_PARTY_LICENSES.txt';
    if (!app && !asset && !favicon && !license) { response.writeHead(404, { 'Content-Type': 'text/plain' }); response.end('Not found'); return; }
    const file = path.join(dist, app ? 'index.html' : pathname.slice(1));
    try {
      const bytes = readFileSync(file);
      const ext = path.extname(file);
      const mime: Record<string, string> = { '.txt': 'text/plain; charset=utf-8', '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
      response.setHeader('Content-Type', mime[ext] ?? 'application/octet-stream');
      response.setHeader('Cache-Control', asset ? 'public, max-age=31536000, immutable' : 'no-store');
      response.setHeader('Content-Length', bytes.byteLength);
      response.end(request.method === 'HEAD' ? undefined : bytes);
    } catch { response.writeHead(404, { 'Content-Type': 'text/plain' }); response.end('Not found'); }
  });
  server.on('error', () => { runtime.close(); console.error('Frontend server could not start; check bind address and port.'); process.exitCode = 1; });
  server.listen(Number(launch.BOOELUO_WEB_HOST_PORT), launch.BOOELUO_WEB_BIND_HOST, () => console.log(`Frontend preview: http://${launch.BOOELUO_WEB_PUBLIC_HOST}:${launch.BOOELUO_WEB_HOST_PORT}; mode ${config.dataSource.mode.toUpperCase()}.`));
  const stop = () => { server.close(() => runtime.close()); server.closeAllConnections(); };
  process.once('SIGTERM', stop); process.once('SIGINT', stop);
}
void main().catch((error: unknown) => { console.error(error instanceof Error ? error.message : 'Preview failed.'); process.exitCode = 1; });
