import type { IncomingMessage, ServerResponse } from 'node:http';
import { BffSessionStore, OidcBffClient, OidcError, safeReturnTo, type SessionRecord } from '../../packages/auth/index.ts';
import { requestBackend, requestUpstreamJson } from '../../packages/transport/http.ts';
import { bodyPolicy, classifyGatewayRoute } from '../gateway-policy.ts';
import { managedAIResponse } from '../managed-ai-response.ts';
import type { ManagedAIRoute } from '../managed-ai-policy.ts';
import type { BffConfig, ServiceTargetConfig } from './config.ts';
import { classifyCoreRoute, validateCoreQuery } from './core-policy.ts';

const jsonHeaders: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'Pragma': 'no-cache',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'",
  'Referrer-Policy': 'no-referrer',
};

function sendJson(res: ServerResponse, status: number, body: unknown, extraHeaders: Record<string, string | string[]> = {}): void {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status, { ...jsonHeaders, ...extraHeaders });
  res.end(JSON.stringify(body));
}

function fail(res: ServerResponse, status: number, code: string, extraHeaders: Record<string, string | string[]> = {}): void {
  sendJson(res, status, { error: { code, message: 'BFF request rejected or unavailable.' } }, extraHeaders);
}

/** Validate peer boundary (Unix socket or loopback) and exact Host/Origin without
 * trusting arbitrary X-Forwarded-* headers. */
export function isTrustedBffPeer(req: IncomingMessage, mode: BffConfig['trustedProxyMode']): boolean {
  const addr = req.socket.remoteAddress;
  const family = req.socket.remoteFamily;
  if (mode === 'caddy-unix-socket') return addr === undefined && family === undefined;
  return addr === '127.0.0.1' || addr === '::ffff:127.0.0.1';
}

export function isAllowedBffOrigin(req: IncomingMessage, publicOrigin: URL, allowNavGet = false): boolean {
  const host = req.headers.host;
  if (typeof host !== 'string' || host.toLowerCase() !== publicOrigin.host.toLowerCase()) return false;
  const method = req.method ?? 'GET';
  const origin = req.headers.origin;
  if (origin !== undefined && origin.toLowerCase() !== publicOrigin.origin.toLowerCase()) return false;
  if (method !== 'GET' && method !== 'HEAD' && origin?.toLowerCase() !== publicOrigin.origin.toLowerCase()) return false;
  const site = req.headers['sec-fetch-site'];
  if (allowNavGet && method === 'GET' && (site === 'cross-site' || site === 'same-site' || site === 'same-origin' || site === 'none' || site === undefined)) {
    return true;
  }
  return site === undefined || site === 'same-origin' || site === 'none';
}

export type ServiceReadinessState = 'online' | 'degraded' | 'offline' | 'disabled' | 'unknown';
export type CoreCapabilitiesSnapshot = Readonly<{
  version: string;
  authentication_configured: boolean;
  resource_registry: boolean;
  registry_snapshots: boolean;
  service_delegation: boolean;
  ingestion: boolean;
}>;
export type MultiServiceReadiness = Readonly<{
  observed_at: string;
  security: Readonly<{ state: ServiceReadinessState; reason: string; configured: boolean }>;
  core: Readonly<{ state: ServiceReadinessState; reason: string; configured: boolean; capabilities: CoreCapabilitiesSnapshot | null }>;
  backend: Readonly<{ state: ServiceReadinessState; reason: string; configured: boolean; audience_configured: boolean }>;
}>;

function parseCoreCapabilities(raw: unknown): CoreCapabilitiesSnapshot | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const c = raw as Record<string, unknown>;
  if (c.version !== '1' || typeof c.authentication_configured !== 'boolean' || typeof c.resource_registry !== 'boolean'
    || typeof c.registry_snapshots !== 'boolean' || typeof c.service_delegation !== 'boolean' || typeof c.ingestion !== 'boolean') {
    return null;
  }
  return {
    version: '1',
    authentication_configured: c.authentication_configured,
    resource_registry: c.resource_registry,
    registry_snapshots: c.registry_snapshots,
    service_delegation: c.service_delegation,
    ingestion: c.ingestion,
  };
}

export type MultiServiceBff = Readonly<{
  readonly authConfigured: boolean;
  readonly coreConfigured: boolean;
  readonly backendConfigured: boolean;
  readonly store: BffSessionStore | null;
  readonly oidc: OidcBffClient | null;
  handle(req: IncomingMessage, res: ServerResponse): boolean;
  probeReadiness(): Promise<MultiServiceReadiness>;
}>;

export function createMultiServiceBff(
  config: BffConfig,
  options: { now?: () => number; oidcClient?: OidcBffClient | null; sessionStore?: BffSessionStore | null } = {},
): MultiServiceBff {
  const now = options.now ?? (() => Date.now());
  const secureCookie = config.publicOrigin.protocol === 'https:';
  const store = options.sessionStore !== undefined
    ? options.sessionStore
    : config.oidc
      ? new BffSessionStore({
          secureCookie,
          coreAudience: config.oidc.coreAudience,
          backendAudience: config.oidc.backendAudience ?? null,
          idleTimeoutMs: config.sessionIdleTimeoutMs,
          absoluteTimeoutMs: config.sessionAbsoluteTimeoutMs,
          now,
        })
      : null;
  const oidc = options.oidcClient !== undefined
    ? options.oidcClient
    : config.oidc && store
      ? new OidcBffClient(config.oidc, store, now)
      : null;

  async function probeCore(): Promise<MultiServiceReadiness['core']> {
    if (!config.core) return { state: 'disabled', reason: 'core_not_configured', configured: false, capabilities: null };
    const [readiness, caps] = await Promise.allSettled([
      requestUpstreamJson(config.core.url, config.core.tls, { method: 'GET', path: '/core/v1/readiness', timeoutMs: 3000, maxBytes: 16384 }),
      requestUpstreamJson(config.core.url, config.core.tls, { method: 'GET', path: '/core/v1/capabilities', timeoutMs: 3000, maxBytes: 16384 }),
    ]);
    const capabilities = caps.status === 'fulfilled' && caps.value.status === 200 ? parseCoreCapabilities(caps.value.json) : null;
    if (readiness.status === 'fulfilled' && readiness.value.status === 200) {
      return { state: 'online', reason: 'core_ready', configured: true, capabilities };
    }
    if (readiness.status === 'fulfilled' && readiness.value.status === 503) {
      return { state: 'degraded', reason: 'core_not_ready', configured: true, capabilities };
    }
    if (capabilities !== null) {
      return { state: 'degraded', reason: 'core_readiness_unconfirmed', configured: true, capabilities };
    }
    return { state: 'offline', reason: 'core_unavailable', configured: true, capabilities: null };
  }

  async function probeBackend(): Promise<MultiServiceReadiness['backend']> {
    const audienceConfigured = !!config.oidc?.backendAudience;
    if (!config.backend) {
      return { state: 'disabled', reason: 'backend_not_configured', configured: false, audience_configured: audienceConfigured };
    }
    const [live, ready] = await Promise.allSettled([
      requestUpstreamJson(config.backend.url, config.backend.tls, { method: 'GET', path: '/health/live', timeoutMs: 3000, maxBytes: 16384 }),
      requestUpstreamJson(config.backend.url, config.backend.tls, { method: 'GET', path: '/health/ready', timeoutMs: 3000, maxBytes: 16384 }),
    ]);
    const liveOk = live.status === 'fulfilled' && live.value.status === 200;
    const readyOk = ready.status === 'fulfilled' && ready.value.status === 200;
    if (liveOk && readyOk) return { state: 'online', reason: 'backend_ready', configured: true, audience_configured: audienceConfigured };
    if (liveOk || ready.status === 'fulfilled') return { state: 'degraded', reason: 'backend_not_ready', configured: true, audience_configured: audienceConfigured };
    return { state: 'offline', reason: 'backend_unavailable', configured: true, audience_configured: audienceConfigured };
  }

  async function probeReadiness(): Promise<MultiServiceReadiness> {
    const [securityState, core, backend] = await Promise.all([
      oidc ? oidc.probeSecurity() : Promise.resolve<'unconfigured'>('unconfigured'),
      probeCore(),
      probeBackend(),
    ]);
    const security: MultiServiceReadiness['security'] = securityState === 'unconfigured'
      ? { state: 'disabled', reason: 'security_not_configured', configured: false }
      : securityState === 'ready'
        ? { state: 'online', reason: 'security_ready', configured: true }
        : { state: 'offline', reason: 'security_unavailable', configured: true };
    return { observed_at: new Date(now()).toISOString(), security, core, backend };
  }

  function proxyToTarget(
    target: ServiceTargetConfig,
    req: IncomingMessage,
    res: ServerResponse,
    rawUrl: string,
    options: {
      bearerToken: string | null;
      responseKind: 'json' | 'media' | 'events';
      bodyKind: 'none' | 'json' | 'upload';
      extraHeaders: Record<string, string>;
      managedAIResponseKind?: ManagedAIRoute['response'] | undefined;
      secretRedactions?: readonly (string | null)[] | undefined;
    },
  ): void {
    const headers: Record<string, string> = {
      ...options.extraHeaders,
      Accept: options.responseKind === 'media' ? 'image/png,image/jpeg,image/gif,image/webp'
        : options.responseKind === 'events' ? 'text/event-stream' : 'application/json',
    };
    if (options.responseKind === 'events' && typeof req.headers['last-event-id'] === 'string' && /^\d{1,16}$/.test(req.headers['last-event-id'])) {
      headers['Last-Event-ID'] = req.headers['last-event-id'];
    }
    if (options.bearerToken) headers.Authorization = 'Bearer ' + options.bearerToken;
    const timeout = options.responseKind === 'events' ? 90_000 : options.bodyKind === 'upload' ? 180_000 : 30_000;
    const upstream = requestBackend(target.url, target.tls, { method: req.method, path: rawUrl, headers, timeout }, (reply) => {
      const status = reply.statusCode ?? 502;
      if (status === 204) {
        reply.resume();
        res.writeHead(204, { 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
      const type = (reply.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
      const allowedType = status < 400 && options.responseKind === 'media'
        ? /^image\/(?:png|jpeg|gif|webp)$/.test(type)
        : status < 400 && options.responseKind === 'events'
          ? type === 'text/event-stream'
          : type === 'application/json';
      if (status < 200 || (status >= 300 && status < 400) || !allowedType) {
        reply.destroy();
        fail(res, 502, 'invalid_upstream_response');
        return;
      }
      if (options.managedAIResponseKind) {
        managedAIResponse(reply, res, options.managedAIResponseKind, [...(options.secretRedactions ?? [])]);
        return;
      }
      res.writeHead(status, {
        'Content-Type': type,
        'Cache-Control': options.responseKind === 'media' && status < 400 ? 'private, no-cache' : 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'",
        'Referrer-Policy': 'no-referrer',
        ...(typeof reply.headers['content-length'] === 'string' ? { 'Content-Length': reply.headers['content-length'] } : {}),
      });
      if (options.responseKind === 'events') res.flushHeaders();
      reply.on('error', () => res.destroy());
      reply.pipe(res);
    });
    upstream.on('timeout', () => { fail(res, 504, 'timeout'); upstream.destroy(); });
    upstream.on('error', () => { if (!res.writableEnded) fail(res, 502, 'upstream_unavailable'); });
    res.on('close', () => upstream.destroy());
    req.on('aborted', () => upstream.destroy());
    if (options.bodyKind === 'none') upstream.end(); else req.pipe(upstream);
  }

  function requireCsrf(req: IncomingMessage, session: SessionRecord | null): boolean {
    if (!store || !session) return false;
    return store.verifyCsrf(session, req.headers['x-csrf-token']);
  }

  function handleAuth(req: IncomingMessage, res: ServerResponse, pathname: string, query: string): void {
    const method = req.method ?? 'GET';
    if (pathname === '/auth/session' && (method === 'GET' || method === 'HEAD')) {
      if (!isAllowedBffOrigin(req, config.publicOrigin)) { fail(res, 403, 'origin_not_allowed'); return; }
      if (!oidc || !store) {
        sendJson(res, 200, {
          auth_configured: false,
          authenticated: false,
          security_state: 'unconfigured',
          user: null,
          csrf_token: null,
          scopes: [],
          audiences: {
            core: { configured: false, available: false, expires_at: null, scopes: [], reason: 'auth_not_configured' },
            backend: { configured: false, available: false, expires_at: null, scopes: [], reason: 'auth_not_configured' },
          },
          expires_at: null,
        });
        return;
      }
      const session = store.getSession(req.headers.cookie, true);
      void oidc.probeSecurity().then(secState => {
        if (method === 'HEAD') { res.writeHead(200, jsonHeaders); res.end(); return; }
        sendJson(res, 200, store.summarize(session, secState, true));
      }).catch(() => fail(res, 503, 'security_unavailable'));
      return;
    }

    if (pathname === '/auth/login' && method === 'GET') {
      if (!isAllowedBffOrigin(req, config.publicOrigin, true)) { fail(res, 403, 'origin_not_allowed'); return; }
      if (!oidc || !store) { fail(res, 503, 'auth_not_configured'); return; }
      const params = new URLSearchParams(query);
      const returnTo = safeReturnTo(params.get('return_to'));
      const rawAcr = params.get('acr_values');
      const stepUp = params.get('step_up');
      let acrValues: 'aal1' | 'aal2' | undefined;
      if (rawAcr !== null && rawAcr !== '') {
        if (rawAcr !== 'aal1' && rawAcr !== 'aal2') { fail(res, 400, 'invalid_acr_values'); return; }
        acrValues = rawAcr;
      } else if (stepUp === '1' || stepUp === 'true') {
        acrValues = 'aal2';
      }
      void oidc.beginLogin(returnTo, acrValues ? { acrValues } : undefined).then(({ authorizationUrl, txCookieHeader }) => {
        if (res.headersSent || res.destroyed) return;
        res.writeHead(302, {
          Location: authorizationUrl,
          'Set-Cookie': txCookieHeader,
          'Cache-Control': 'no-store',
          'Pragma': 'no-cache',
          'Referrer-Policy': 'no-referrer',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end();
      }).catch((error: unknown) => {
        const code = error instanceof OidcError ? error.code : 'security_unavailable';
        const status = error instanceof OidcError ? error.status : 503;
        fail(res, status, code);
      });
      return;
    }

    if (pathname === '/auth/login/backend' && method === 'GET') {
      if (!isAllowedBffOrigin(req, config.publicOrigin, true)) { fail(res, 403, 'origin_not_allowed'); return; }
      if (!oidc || !store) { fail(res, 503, 'auth_not_configured'); return; }
      const session = store.getSession(req.headers.cookie, true);
      if (!session) { fail(res, 401, 'unauthenticated'); return; }
      const params = new URLSearchParams(query);
      const returnTo = safeReturnTo(params.get('return_to'));
      void oidc.beginBackendLogin(session, returnTo).then(({ authorizationUrl, txCookieHeader }) => {
        if (res.headersSent || res.destroyed) return;
        res.writeHead(302, {
          Location: authorizationUrl,
          'Set-Cookie': txCookieHeader,
          'Cache-Control': 'no-store',
          'Pragma': 'no-cache',
          'Referrer-Policy': 'no-referrer',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end();
      }).catch((error: unknown) => {
        const code = error instanceof OidcError ? error.code : 'security_unavailable';
        const status = error instanceof OidcError ? error.status : 503;
        fail(res, status, code);
      });
      return;
    }

    if (pathname === '/auth/callback' && method === 'GET') {
      // OIDC browser redirects from Security are top-level cross-site GET navigations.
      if (!isAllowedBffOrigin(req, config.publicOrigin, true)) { fail(res, 403, 'origin_not_allowed'); return; }
      if (!oidc || !store) { fail(res, 503, 'auth_not_configured'); return; }
      const params = new URLSearchParams(query);
      void oidc.completeCallback(params, req.headers.cookie).then(({ sessionCookieHeader, clearTxCookieHeader, returnTo, nextRedirect }) => {
        if (res.headersSent || res.destroyed) return;
        const cookies = sessionCookieHeader ? [sessionCookieHeader, clearTxCookieHeader] : clearTxCookieHeader;
        res.writeHead(302, {
          Location: nextRedirect ?? returnTo,
          'Set-Cookie': cookies,
          'Cache-Control': 'no-store',
          'Pragma': 'no-cache',
          'Referrer-Policy': 'no-referrer',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end();
      }).catch((error: unknown) => {
        const code = error instanceof OidcError ? error.code : 'oidc_callback_failed';
        const status = error instanceof OidcError ? error.status : 400;
        fail(res, status, code, { 'Set-Cookie': store.clearTxCookieHeader() });
      });
      return;
    }

    if (pathname === '/auth/logout' && method === 'POST') {
      if (!isAllowedBffOrigin(req, config.publicOrigin)) { fail(res, 403, 'origin_not_allowed'); return; }
      if (!oidc || !store) { fail(res, 503, 'auth_not_configured'); return; }
      const session = store.getSession(req.headers.cookie, false);
      if (session && !requireCsrf(req, session)) { fail(res, 403, 'csrf_invalid'); return; }
      void oidc.logout(session).then(({ clearCookieHeader, endSessionUrl }) => {
        sendJson(res, 200, { logged_out: true, ...(endSessionUrl ? { end_session_url: endSessionUrl } : {}) }, { 'Set-Cookie': clearCookieHeader });
      }).catch(() => fail(res, 500, 'logout_failed'));
      return;
    }

    if (pathname === '/auth/backchannel-logout' && method === 'POST') {
      if (!oidc || !store) { fail(res, 503, 'auth_not_configured'); return; }
      const ctype = (req.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
      if (ctype !== 'application/x-www-form-urlencoded') { fail(res, 415, 'unsupported_media_type'); return; }
      const chunks: Buffer[] = [];
      let total = 0;
      let aborted = false;
      req.on('data', (chunk: Buffer) => {
        total += chunk.byteLength;
        if (total > 16384) {
          aborted = true;
          fail(res, 413, 'body_too_large');
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (aborted) return;
        const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
        const logoutToken = form.get('logout_token');
        if (!logoutToken) { fail(res, 400, 'logout_token_missing'); return; }
        void oidc.handleBackchannelLogout(logoutToken).then(() => {
          sendJson(res, 200, { ok: true });
        }).catch((error: unknown) => {
          const code = error instanceof OidcError ? error.code : 'logout_token_invalid';
          const status = error instanceof OidcError ? error.status : 400;
          fail(res, status, code);
        });
      });
      return;
    }

    if (pathname === '/auth/refresh' && method === 'POST') {
      if (!isAllowedBffOrigin(req, config.publicOrigin)) { fail(res, 403, 'origin_not_allowed'); return; }
      if (!oidc || !store) { fail(res, 503, 'auth_not_configured'); return; }
      const session = store.getSession(req.headers.cookie, false);
      if (!session) { fail(res, 401, 'unauthenticated', { 'Set-Cookie': store.clearSessionCookieHeader() }); return; }
      if (!requireCsrf(req, session)) { fail(res, 403, 'csrf_invalid'); return; }
      void oidc.refreshCoreToken(session).then(async updated => {
        if (!updated) {
          fail(res, 401, 'session_expired', { 'Set-Cookie': store.clearSessionCookieHeader() });
          return;
        }
        if (config.oidc?.backendAudience && updated.backendRefreshToken) {
          await oidc.refreshBackendToken(updated).catch(() => { /* Keep valid Core session intact on transient Backend refresh failure. */ });
        }
        sendJson(res, 200, store.summarize(updated, 'ready', true));
      }).catch((error: unknown) => {
        const code = error instanceof OidcError ? error.code : 'security_unavailable';
        const status = error instanceof OidcError ? error.status : 503;
        fail(res, status, code);
      });
      return;
    }

    fail(res, 404, 'gateway_route_not_allowed');
  }

  function handleCore(req: IncomingMessage, res: ServerResponse, rawUrl: string, pathname: string, query: string): void {
    if (!isAllowedBffOrigin(req, config.publicOrigin)) { fail(res, 403, 'origin_not_allowed'); return; }
    if (!config.core) { fail(res, 503, 'core_not_configured'); return; }
    const method = req.method ?? 'GET';
    const decision = classifyCoreRoute(method, pathname);
    if (decision.kind === 'unsupported-bearer-write') { fail(res, 501, decision.code); return; }
    if (decision.kind === 'deny') { fail(res, 404, 'gateway_route_not_allowed'); return; }
    if (!validateCoreQuery(decision.route, query)) { fail(res, 400, 'invalid_parameter'); return; }
    const isUpload = decision.route.operation === 'create-ingestion';
    const isJsonWrite = !isUpload && method !== 'GET' && method !== 'HEAD';
    if (!isUpload && !isJsonWrite) {
      if (req.headers['transfer-encoding']) { fail(res, 411, 'length_required'); return; }
      if (req.headers['content-length'] && req.headers['content-length'] !== '0') { fail(res, 400, 'unexpected_body'); return; }
    }

    if (decision.route.access === 'public') {
      proxyToTarget(config.core, req, res, rawUrl, { bearerToken: null, responseKind: 'json', bodyKind: 'none', extraHeaders: {} });
      return;
    }
    if (!store || !oidc) { fail(res, 503, 'auth_not_configured'); return; }
    const session = store.getSession(req.headers.cookie, true);
    if (!session) { fail(res, 401, 'unauthenticated'); return; }
    if (method !== 'GET' && method !== 'HEAD' && !requireCsrf(req, session)) {
      fail(res, 403, 'csrf_invalid');
      return;
    }
    const extraHeaders: Record<string, string> = {};
    if (isUpload) {
      const idem = req.headers['idempotency-key'];
      if (typeof idem !== 'string' || !/^[a-zA-Z0-9._:-]{1,128}$/.test(idem)) {
        fail(res, 400, 'invalid_idempotency_key');
        return;
      }
      extraHeaders['Idempotency-Key'] = idem;
      if (typeof req.headers['content-type'] === 'string') extraHeaders['Content-Type'] = req.headers['content-type'];
      if (typeof req.headers['content-length'] === 'string') extraHeaders['Content-Length'] = req.headers['content-length'];
    } else if (isJsonWrite) {
      if (typeof req.headers['content-type'] === 'string') extraHeaders['Content-Type'] = req.headers['content-type'];
      if (typeof req.headers['content-length'] === 'string') extraHeaders['Content-Length'] = req.headers['content-length'];
    }
    const forwardWithCoreToken = (activeSession: SessionRecord) => {
      const token = store.getServiceToken(activeSession, 'core');
      if (!token) { fail(res, 401, 'core_token_unavailable'); return; }
      if (decision.route.requiredScope && !token.scopes.includes(decision.route.requiredScope)) {
        fail(res, 403, 'insufficient_scope');
        return;
      }
      proxyToTarget(config.core!, req, res, rawUrl, {
        bearerToken: token.token,
        responseKind: decision.route.operation === 'get-post-original' || decision.route.operation === 'get-post-preview' ? 'media' : 'json',
        bodyKind: isUpload ? 'upload' : (isJsonWrite ? 'json' : 'none'),
        extraHeaders,
      });
    };
    if (store.getServiceToken(session, 'core')) {
      forwardWithCoreToken(session);
      return;
    }
    // Attempt single-flight refresh if Core token expired while session is still active.
    if (session.coreRefreshToken) {
      void oidc.refreshCoreToken(session).then(refreshed => {
        if (!refreshed) { fail(res, 401, 'session_expired', { 'Set-Cookie': store.clearSessionCookieHeader() }); return; }
        forwardWithCoreToken(refreshed);
      }).catch(() => fail(res, 503, 'security_unavailable'));
      return;
    }
    fail(res, 401, 'core_token_unavailable');
  }

  function handleBackend(req: IncomingMessage, res: ServerResponse, rawUrl: string, pathname: string, query: string): void {
    if (!isAllowedBffOrigin(req, config.publicOrigin)) { fail(res, 403, 'origin_not_allowed'); return; }
    const method = req.method ?? 'GET';
    if (pathname === '/v1/frontend/readiness' && (method === 'GET' || method === 'HEAD')) {
      if (query) { fail(res, 400, 'invalid_parameter'); return; }
      void probeReadiness().then(snapshot => {
        if (method === 'HEAD') { res.writeHead(200, jsonHeaders); res.end(); return; }
        sendJson(res, 200, snapshot);
      }).catch(() => fail(res, 503, 'readiness_unavailable'));
      return;
    }
    if (pathname === '/v1/frontend/diagnostics' && (method === 'GET' || method === 'HEAD')) {
      if (query) { fail(res, 400, 'invalid_parameter'); return; }
      // Never expose credentials, file paths, private keys, or provider URLs.
      const diag = {
        mode: 'multi-service-bff',
        backend_endpoint: config.backend?.url.origin ?? null,
        core_endpoint: config.core?.url.origin ?? null,
        auth_configured: !!oidc,
        backend_audience_configured: !!config.oidc?.backendAudience,
        admin_writes_enabled: !!oidc || config.adminWritesEnabled,
      };
      if (method === 'HEAD') { res.writeHead(200, jsonHeaders); res.end(); return; }
      sendJson(res, 200, diag);
      return;
    }
    if (!config.backend) { fail(res, 503, 'backend_not_configured'); return; }
    const route = classifyGatewayRoute(method, pathname);
    if (!route) { fail(res, 404, 'gateway_route_not_allowed'); return; }
    // In integrated mode (OIDC configured), authoritative service permissions + CSRF
    // replace the legacy global web_admin_writes switch.
    if (!oidc && (route.access === 'admin' || route.operation === 'resolve-duplicate' || route.operation === 'post-soft-delete' || route.operation === 'deletion-intent') && method !== 'GET' && method !== 'HEAD' && !config.adminWritesEnabled) {
      fail(res, 403, 'admin_writes_disabled');
      return;
    }
    const body = bodyPolicy(route, req.headers, query);
    if (!body.ok) { fail(res, body.status, body.code); return; }

    if (route.access === 'public') {
      proxyToTarget(config.backend, req, res, rawUrl, {
        bearerToken: null,
        responseKind: route.response,
        bodyKind: route.body,
        extraHeaders: body.headers,
      });
      return;
    }

    // Strict audience isolation: Backend routes NEVER accept or forward a Core-only
    // (`aud=core-api`) token. Require an authenticated session with a verified
    // distinct Backend-audience token and CSRF protection on state-changing requests.
    if (!store || !oidc) { fail(res, 503, 'auth_not_configured'); return; }
    const session = store.getSession(req.headers.cookie, true);
    if (!session) { fail(res, 401, 'unauthenticated'); return; }
    if (method !== 'GET' && method !== 'HEAD' && !requireCsrf(req, session)) {
      fail(res, 403, 'csrf_invalid');
      return;
    }
    const credentialRoute = pathname.startsWith('/v1/credentials/');
    const snapshotRoute = /^\/v1\/jobs\/[^/]+\/execution-snapshot$/.test(pathname);
    const libraryDelegation = !!config.core && (route.operation === 'job-attention' ||
      route.operation === 'duplicates' || route.operation === 'resolve-duplicate');
    const requiresCore = libraryDelegation || credentialRoute || snapshotRoute ||
      route.operation === 'profile-apply' || route.operation === 'step-retry' || route.operation === 'native-media-link' ||
      route.operation === 'core-runtime-status' || route.operation === 'core-runtime-probe' ||
      route.operation === 'native-similar' || route.operation === 'core-search' || route.operation === 'core-graph';
    const forwardWithBackendToken = (activeSession: SessionRecord) => {
      const token = store.getServiceToken(activeSession, 'backend');
      if (!token) {
        fail(res, config.oidc?.backendAudience ? 401 : 503, config.oidc?.backendAudience ? 'backend_token_unavailable' : 'backend_audience_unavailable');
        return;
      }
      if ((route.operation === 'budget-admin-read' || route.operation === 'budget-admin-write') && !token.scopes.includes('backend.jobs.admin')) {
        fail(res, 403, 'insufficient_scope');
        return;
      }
      const extraHeaders: Record<string, string> = { ...body.headers };
      if (libraryDelegation || route.operation === 'profile-apply' || route.operation === 'step-retry' || route.operation === 'native-media-link' || route.operation === 'core-runtime-status' || route.operation === 'core-runtime-probe' || route.operation === 'native-similar' || route.operation === 'core-search' || route.operation === 'core-graph') {
        const coreTok = store.getServiceToken(activeSession, 'core');
        if (!coreTok) { fail(res, 401, 'core_token_unavailable'); return; }
        const coreScope = libraryDelegation || route.operation === 'native-media-link' ? 'core.library.read' : 'core.registry.use';
        const readRoute = (libraryDelegation && method === 'GET') || ((route.operation === 'native-media-link' || route.operation === 'core-runtime-status') && method === 'GET') || route.operation === 'native-similar' || route.operation === 'core-search' || route.operation === 'core-graph';
        const backendAllowed = token.scopes.includes('backend.jobs.write') || (readRoute && token.scopes.includes('backend.jobs.read'));
        const needsLibraryRead = route.operation === 'native-similar' || route.operation === 'core-search' || route.operation === 'core-graph';
        if (!coreTok.scopes.includes(coreScope) || (needsLibraryRead && !coreTok.scopes.includes('core.library.read')) || !backendAllowed) {
          fail(res, 403, 'insufficient_scope'); return;
        }
        // Both credentials are taken from this same verified server-side
        // session. Browser-supplied delegation/authorization headers are ignored.
        extraHeaders['X-Core-Delegation-Token'] = coreTok.token;
      }
      if (credentialRoute) {
        const resId = req.headers['x-core-resource-id'];
        if (typeof resId !== 'string' || !/^[1-9][0-9]{0,18}$/.test(resId)) {
          fail(res, 400, 'invalid_core_resource_id'); return;
        }
        const coreTok = store.getServiceToken(activeSession, 'core');
        if (!coreTok) { fail(res, 401, 'core_token_unavailable'); return; }
        extraHeaders['X-Core-Resource-Id'] = resId;
        extraHeaders['X-Core-Bearer-Token'] = coreTok.token;
      }
      if (snapshotRoute) {
        const coreTok = store.getServiceToken(activeSession, 'core');
        if (!coreTok) { fail(res, 401, 'core_token_unavailable'); return; }
        extraHeaders['X-Core-Delegation-Token'] = coreTok.token;
      }
      proxyToTarget(config.backend!, req, res, rawUrl, {
        bearerToken: token.token,
        responseKind: route.response,
        bodyKind: route.body,
        extraHeaders,
        ...(route.managedAI ? { managedAIResponseKind: route.managedAI.response, secretRedactions: [token.token] } : {}),
      });
    };
    const forwardWithCoreIfRequired = (activeSession: SessionRecord) => {
      if (!requiresCore || store.getServiceToken(activeSession, 'core')) {
        forwardWithBackendToken(activeSession);
        return;
      }
      if (!activeSession.coreRefreshToken) { fail(res, 401, 'core_token_unavailable'); return; }
      void oidc.refreshCoreToken(activeSession).then(refreshed => {
        if (!refreshed) { fail(res, 401, 'session_expired', { 'Set-Cookie': store.clearSessionCookieHeader() }); return; }
        forwardWithBackendToken(refreshed);
      }).catch(() => fail(res, 503, 'security_unavailable'));
    };
    if (store.getServiceToken(session, 'backend')) {
      forwardWithCoreIfRequired(session);
      return;
    }
    if (config.oidc?.backendAudience && session.backendRefreshToken) {
      void oidc.refreshBackendToken(session).then(refreshed => {
        if (!refreshed) { fail(res, 401, 'backend_token_unavailable'); return; }
        forwardWithCoreIfRequired(refreshed);
      }).catch(() => fail(res, 503, 'security_unavailable'));
      return;
    }
    fail(res, config.oidc?.backendAudience ? 401 : 503, config.oidc?.backendAudience ? 'backend_token_unavailable' : 'backend_audience_unavailable');
  }

  return {
    authConfigured: !!oidc,
    coreConfigured: !!config.core,
    backendConfigured: !!config.backend,
    store,
    oidc,
    probeReadiness,
    handle(req: IncomingMessage, res: ServerResponse): boolean {
      const raw = req.url ?? '';
      if (!/^\/(?:auth|core\/v1|v1|health)(?:\/|\?|$)/.test(raw)) return false;
      if (config.listenMode !== 'https' && !isTrustedBffPeer(req, config.trustedProxyMode)) { fail(res, 403, 'origin_not_allowed'); return true; }
      if (raw.length > 8192 || /[\u0000-\u0020\u007f\\#]/.test(raw)) { fail(res, 400, 'invalid_path'); return true; }
      const qIndex = raw.indexOf('?');
      const pathname = qIndex >= 0 ? raw.slice(0, qIndex) : raw;
      const query = qIndex >= 0 ? raw.slice(qIndex + 1) : '';
      if (pathname.startsWith('/auth/')) { handleAuth(req, res, pathname, query); return true; }
      if (pathname.startsWith('/core/v1/')) { handleCore(req, res, raw, pathname, query); return true; }
      handleBackend(req, res, raw, pathname, query);
      return true;
    },
  };
}
