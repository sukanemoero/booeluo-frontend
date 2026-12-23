import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import tls from 'node:tls';
import { isIP, type LookupFunction } from 'node:net';
import type { TLSSocket } from 'node:tls';
import { EndpointError, permittedAddress, type TlsMaterial } from './endpoint.ts';

export type TransportCheck = 'accepted' | 'denied' | 'unavailable' | 'not_checked' | 'not_applicable';
export type TransportStage = 'policy' | 'dns' | 'tcp' | 'tls';
type Observe = (stage: TransportStage, result: TransportCheck) => void;
function pinnedLookup(target: URL, observe: Observe): LookupFunction {
  return (hostname, settings, callback) => {
    if (hostname !== target.hostname) { observe('policy', 'denied'); callback(new EndpointError('endpoint_address_blocked'), '', 4); return; }
    dns.lookup(hostname, { family: 4, all: true }, (error, records) => {
      if (error || !records.length) { observe('dns', 'unavailable'); callback(error ?? new EndpointError('endpoint_dns_unavailable'), '', 4); return; }
      observe('dns', 'accepted');
      if (records.some(record => record.family !== 4 || !permittedAddress(record.address, target))) {
        observe('policy', 'denied'); callback(new EndpointError('endpoint_address_blocked'), '', 4); return;
      }
      const selected = records[0]!;
      observe('policy', 'accepted');
      callback(null, settings.all ? [selected] : selected.address, 4);
    });
  };
}
function normalizeTrust(trust: string | TlsMaterial | null | undefined): TlsMaterial {
  if (!trust) return {};
  return typeof trust === 'string' ? { caPem: trust } : trust;
}
/** Explicit HTTP CONNECT tunnel when an egress/mesh proxy is configured.
 * Never falls back to direct egress if the proxy refuses or fails. */
function createProxyAgent(target: URL, material: TlsMaterial, observe: Observe): https.Agent {
  const proxy = material.proxyUrl!;
  const targetPort = Number(target.port || 443);
  const proxySecure = proxy.protocol === 'https:';
  const proxyPort = Number(proxy.port || (proxySecure ? 443 : 80));
  const agent = new https.Agent({ keepAlive: false });
  const originalCreate = agent.createConnection;
  void originalCreate;
  (agent as unknown as { createConnection: (opts: unknown, cb: (err: Error | null, socket?: TLSSocket) => void) => void }).createConnection = (_opts, callback) => {
    if (isIP(proxy.hostname) === 4 && !permittedAddress(proxy.hostname, proxy)) {
      observe('policy', 'denied');
      callback(new EndpointError('endpoint_address_blocked'));
      return;
    }
    const connectReq = (proxySecure ? https : http).request({
      hostname: proxy.hostname,
      port: proxyPort,
      method: 'CONNECT',
      path: `${target.hostname}:${targetPort}`,
      headers: { Host: `${target.hostname}:${targetPort}` },
      agent: false,
      family: 4,
      lookup: pinnedLookup(proxy, observe),
      ...(proxySecure ? { rejectUnauthorized: true, ...(material.caPem ? { ca: material.caPem } : {}) } : {}),
    });
    const timer = setTimeout(() => connectReq.destroy(new EndpointError('endpoint_connect_timeout')), 5000);
    const done = (err: Error | null, sock?: TLSSocket) => { clearTimeout(timer); callback(err, sock); };
    connectReq.once('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        observe('tcp', 'denied');
        done(new EndpointError('proxy_connect_rejected'));
        return;
      }
      observe('tcp', 'accepted');
      const secureSocket = tls.connect({
        socket,
        host: target.hostname,
        ...(isIP(target.hostname) ? {} : { servername: target.hostname }),
        rejectUnauthorized: true,
        ...(material.caPem ? { ca: material.caPem } : {}),
        ...(material.certPem && material.keyPem ? { cert: material.certPem, key: material.keyPem } : {}),
      });
      secureSocket.once('secureConnect', () => { observe('tls', 'accepted'); done(null, secureSocket); });
      secureSocket.once('error', (error: NodeJS.ErrnoException) => {
        observe('tls', /CERT|TLS|SELF_SIGNED|UNABLE_TO_VERIFY|DEPTH_ZERO|HOSTNAME/.test(error.code ?? '') ? 'denied' : 'unavailable');
        done(error);
      });
    });
    connectReq.once('error', (error) => { observe('tcp', 'unavailable'); done(error); });
    connectReq.end();
  };
  return agent;
}
/** Both probes and proxy requests use the same pinned lookup. No secondary
 * DNS resolution, redirects, connection pooling or ambient proxy routing.
 * TLS retains the original URL hostname for certificate verification and
 * optionally attaches workload mTLS client certificates or an explicit proxy.
 */
export function requestBackend(target: URL, trust: string | TlsMaterial | null, options: http.RequestOptions, onResponse: (response: http.IncomingMessage) => void, observe: Observe = () => {}): http.ClientRequest {
  const material = normalizeTrust(trust);
  const literal = isIP(target.hostname) === 4;
  const secure = target.protocol === 'https:';
  if (literal) {
    observe('dns', 'not_applicable');
    if (!permittedAddress(target.hostname, target)) { observe('policy', 'denied'); throw new EndpointError('endpoint_address_blocked'); }
    observe('policy', 'accepted');
  }
  if (!secure) observe('tls', 'not_applicable');
  const useTunnel = secure && !!material.proxyUrl;
  const agent = useTunnel ? createProxyAgent(target, material, observe) : false;
  const requestOptions: https.RequestOptions = {
    ...options, hostname: target.hostname, port: target.port || (secure ? 443 : 80),
    // Explicit family 4 disables family autoselection; the pinned lookup
    // independently rejects non-IPv4 and prohibited destinations.
    protocol: target.protocol, agent, family: 4,
    ...(useTunnel ? {} : { lookup: pinnedLookup(target, observe) }),
    ...(secure && !useTunnel ? {
      rejectUnauthorized: true,
      ...(material.caPem ? { ca: material.caPem } : {}),
      ...(material.certPem && material.keyPem ? { cert: material.certPem, key: material.keyPem } : {}),
    } : {}),
  };
  const request = (secure ? https : http).request(requestOptions, onResponse);
  let phase: TransportStage = literal ? 'tcp' : 'dns';
  let connected = false;
  const deadline = setTimeout(() => request.destroy(new EndpointError('endpoint_connect_timeout')), 5000);
  const clearDeadline = () => clearTimeout(deadline);
  request.once('socket', socket => {
    socket.once('lookup', (error) => {
      if (!error) phase = 'tcp';
      else if ((error as NodeJS.ErrnoException).code === 'endpoint_address_blocked') phase = 'policy';
    });
    socket.once('connect', () => {
      observe('tcp','accepted'); phase = 'tls';
      if (!secure) { connected = true; clearDeadline(); }
    });
    if (secure) (socket as TLSSocket).once('secureConnect', () => {
      observe('tls','accepted'); connected = true; clearDeadline();
    });
  });
  request.once('error', (error: NodeJS.ErrnoException) => {
    clearDeadline();
    if (!connected) {
      if (error.code === 'endpoint_address_blocked') observe('policy','denied');
      else observe(phase, phase === 'tls' && /CERT|TLS|SELF_SIGNED|UNABLE_TO_VERIFY|DEPTH_ZERO|HOSTNAME/.test(error.code ?? '') ? 'denied' : 'unavailable');
    }
  });
  request.once('response', clearDeadline);
  request.once('close', clearDeadline);
  return request;
}
export type UpstreamJsonResponse = Readonly<{
  status: number;
  contentType: string;
  body: string;
  json: unknown;
}>;
/** Bounded server-side JSON/form HTTP helper for OIDC and service readiness.
 * Rejects redirects, enforces response byte caps, and preserves pinned TLS/proxy. */
export function requestUpstreamJson(
  target: URL,
  trust: string | TlsMaterial | null,
  options: { method?: 'GET' | 'POST'; path: string; headers?: Record<string, string>; body?: string; timeoutMs?: number; maxBytes?: number; signal?: AbortSignal },
): Promise<UpstreamJsonResponse> {
  const maxBytes = options.maxBytes ?? 262144;
  const timeoutMs = options.timeoutMs ?? 5000;
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) { reject(new EndpointError('request_aborted')); return; }
    let settled = false;
    const finish = (fn: () => void) => { if (!settled) { settled = true; cleanup(); fn(); } };
    const headers: Record<string, string> = { Accept: 'application/json', ...(options.headers ?? {}) };
    if (options.body !== undefined) headers['Content-Length'] = String(Buffer.byteLength(options.body, 'utf8'));
    let req: http.ClientRequest;
    try {
      req = requestBackend(target, trust, { method: options.method ?? 'GET', path: options.path, headers, timeout: timeoutMs }, (res) => {
        const status = res.statusCode ?? 502;
        if (status >= 300 && status < 400) {
          res.destroy();
          finish(() => reject(new EndpointError('upstream_redirect_rejected')));
          return;
        }
        const contentType = (res.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
        const chunks: Buffer[] = [];
        let total = 0;
        res.on('data', (chunk: Buffer | string) => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          total += buf.byteLength;
          if (total > maxBytes) {
            res.destroy();
            finish(() => reject(new EndpointError('upstream_response_too_large')));
            return;
          }
          chunks.push(buf);
        });
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json: unknown = undefined;
          if (contentType === 'application/json' && text.length > 0) {
            try { json = JSON.parse(text) as unknown; } catch { /* Caller inspects json vs status. */ }
          }
          finish(() => resolve({ status, contentType, body: text, json }));
        });
        res.on('error', () => finish(() => reject(new EndpointError('upstream_read_failed'))));
      });
    } catch (error) {
      reject(error);
      return;
    }
    const onAbort = () => { req.destroy(); finish(() => reject(new EndpointError('request_aborted'))); };
    const cleanup = () => { options.signal?.removeEventListener('abort', onAbort); };
    options.signal?.addEventListener('abort', onAbort, { once: true });
    req.on('timeout', () => { req.destroy(); finish(() => reject(new EndpointError('upstream_timeout'))); });
    req.on('error', (error) => finish(() => reject(error instanceof EndpointError ? error : new EndpointError('upstream_unavailable'))));
    if (options.body !== undefined) req.write(options.body);
    req.end();
  });
}
