import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import { readFileSync } from 'node:fs';
import { rootCertificates } from 'node:tls';

/** Container liveness probe for whichever listener BOOELUO_BFF_LISTEN_MODE selects.
 * The HTTPS probe verifies the certificate against the public origin's hostname. */
const env = (key: string): string | undefined => process.env[key]?.trim() || undefined;

function probe(): http.ClientRequest {
  const common = { path: '/healthz', timeout: 4000 };
  if (env('BOOELUO_BFF_LISTEN_MODE') !== 'https') {
    return http.get({ ...common, socketPath: env('BOOELUO_GATEWAY_SOCKET') ?? '/run/booeluo-gateway/gateway.sock' });
  }
  const caFile = env('BOOELUO_TLS_CA_FILE') ?? env('BOOELUO_PEER_CA_FILE');
  const origin = env('BOOELUO_PUBLIC_ORIGIN') ?? env('BOOELUO_BFF_PUBLIC_ORIGIN');
  const name = origin ? new URL(origin).hostname : '127.0.0.1';
  return https.get({
    ...common,
    host: env('BOOELUO_BFF_LISTEN_HOST') === '::1' ? '::1' : '127.0.0.1',
    port: Number(env('BOOELUO_BFF_LISTEN_PORT') ?? '18446'),
    ...(isIP(name) ? {} : { servername: name }),
    ...(caFile ? { ca: [...rootCertificates, readFileSync(caFile, 'utf8')] } : {}),
  });
}

const request = probe();
request.on('response', response => { response.resume(); process.exitCode = response.statusCode === 200 ? 0 : 1; });
request.on('timeout', () => request.destroy(new Error('timeout')));
request.on('error', error => { console.error('Health probe failed: ' + ((error as NodeJS.ErrnoException).code ?? error.message)); process.exitCode = 1; });
