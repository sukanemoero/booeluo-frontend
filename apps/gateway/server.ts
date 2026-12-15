import http from 'node:http';
import net from 'node:net';
import { lstatSync, realpathSync, unlinkSync } from 'node:fs';
import { isTrustedGatewayPeer } from '../../scripts/gateway-policy.ts';
process.umask(0o077);
import { createFrontendRuntime } from '../../scripts/connection/runtime.ts';
import { loadLaunch, readLaunchConfig, ROOT } from '../../scripts/launch.ts';
import { parseConfig } from '../../src/app/config.ts';
import { connectionFailure } from '../../scripts/connection/manager.ts';

const mode = process.env.BOOELUO_DEPLOY_MODE;
if (mode !== 'live' && mode !== 'offline') throw new Error('Select live or offline.');
if (process.env.BOOELUO_GATEWAY_CONTAINER !== '1') throw new Error('Use the Compose gateway launcher.');
const settings = loadLaunch();
const live = mode === 'live';
const { config, gatewayEnv } = readLaunchConfig(settings, ROOT, process.env, live);
if (gatewayEnv.BOOELUO_API_URL || gatewayEnv.BOOELUO_API_CLIENT_TOKEN_FILE || gatewayEnv.BOOELUO_API_ADMIN_TOKEN_FILE) throw new Error('Container mode uses the encrypted connection manager, not legacy token files.');
if (live && (process.env.BOOELUO_WEB_VAULT_KEY_PROVIDER !== 'secret-file' || !process.env.BOOELUO_WEB_VAULT_DIR || !process.env.BOOELUO_WEB_VAULT_IDENTITY_FILE)) throw new Error('Run the explicit vault initializer before Live Mode.');
const runtime = createFrontendRuntime(parseConfig({ ...config, app: { ...config.app, initialRoute: live ? '/system' : config.app.initialRoute } }), Number(settings.BOOELUO_WEB_HOST_PORT), ROOT, gatewayEnv);
const server = http.createServer({ requestTimeout: 180000, headersTimeout: 10000 }, (req, res) => {
  // Only the private socket mounted into Caddy is accepted.
  if (!isTrustedGatewayPeer(req)) { connectionFailure(res, 403, 'origin_not_allowed'); return; }
  if (runtime.handle(req, res)) return;
  if ((req.url === '/runtime-config.json' || req.url === '/healthz') && (req.method === 'GET' || req.method === 'HEAD')) {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify(req.url === '/healthz' ? { status: 'ok', scope: 'gateway-http-only' } : runtime.config));
    return;
  }
  connectionFailure(res, 404, 'gateway_route_not_allowed');
});
server.on('error', () => { runtime.close(); process.exitCode = 1; console.error('Gateway listener failed.'); });
const dir = '/run/booeluo-gateway';
const socket = dir + '/gateway.sock';
async function prepareSocket(): Promise<void> {
  const st = lstatSync(dir);
  if (!st.isDirectory() || st.uid !== process.getuid?.() || (st.mode & 0o077) !== 0 || realpathSync(dir) !== dir) throw new Error('Gateway socket directory must be owner-private.');
  let old;
  try { old = lstatSync(socket); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return; throw error; }
  if (!old.isSocket() || old.uid !== process.getuid?.()) throw new Error('Unsafe gateway socket path.');
  // Only remove the exact stale socket after the OS refuses a connection.
  // Live mode already owns the exclusive database session.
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
  await prepareSocket();
  server.listen(socket, () => console.log('Gateway ready on private Unix socket; mode=' + mode));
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
