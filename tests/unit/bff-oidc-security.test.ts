import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createMultiServiceBff } from '../../scripts/bff/router.ts';
import { StaticJwksResolver, verifyAccessToken, verifyIdToken } from '../../packages/auth/jwt.ts';
import { BffSessionStore } from '../../packages/auth/session.ts';
import { OidcBffClient } from '../../packages/auth/oidc.ts';
import { loadBffConfig } from '../../scripts/bff/config.ts';

function makeRsaJwk(kid: string) {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...(publicKey.export({ format: 'jwk' }) as Record<string, unknown>), kid, use: 'sig', alg: 'RS256' };
  const signJwt = (header: Record<string, unknown>, payload: Record<string, unknown>): string => {
    const h = Buffer.from(JSON.stringify(header)).toString('base64url');
    const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const s = sign('RSA-SHA256', Buffer.from(`${h}.${p}`, 'ascii'), privateKey).toString('base64url');
    return `${h}.${p}.${s}`;
  };
  return { kid, jwk, signJwt };
}

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
  });
}

function closeServer(server: http.Server): Promise<void> {
  return new Promise(resolve => server.close(() => resolve()));
}

function rawRequest(port: number, reqPath: string, options: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: reqPath,
      method: options.method ?? 'GET',
      headers: { Host: `127.0.0.1:${port}`, ...(options.headers ?? {}) },
    }, res => {
      const chunks: Buffer[] = [];
      res.on('data', c => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

function extractCookies(setCookie: string | string[] | undefined): Record<string, string> {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const out: Record<string, string> = {};
  for (const raw of list) {
    const first = raw.split(';')[0] ?? '';
    const eq = first.indexOf('=');
    if (eq > 0) out[first.slice(0, eq)] = first.slice(eq + 1);
  }
  return out;
}

test('JWT verification rejects alg=none, unknown kid, wrong nonce, multi-audience, ID token as access token, and expiry', async () => {
  const key = makeRsaJwk('key-1');
  const jwks = new StaticJwksResolver({ keys: [key.jwk] });
  const now = 1_700_000_000;
  const issuer = 'https://auth.example.test/realms/booeluo';

  const validId = key.signJwt({ alg: 'RS256', typ: 'JWT', kid: 'key-1' }, {
    iss: issuer, sub: 'user-1', aud: 'frontend-gateway', nonce: 'n-1', iat: now - 5, exp: now + 300, acr: 'aal2',
  });
  const parsedId = await verifyIdToken(validId, jwks, { issuer, clientId: 'frontend-gateway', nonce: 'n-1', nowSec: now });
  assert.equal(parsedId.sub, 'user-1');
  assert.equal(parsedId.acr, 'aal2');

  await assert.rejects(() => verifyIdToken(validId, jwks, { issuer, clientId: 'frontend-gateway', nonce: 'wrong-nonce', nowSec: now }), /id_token_nonce_mismatch/);
  await assert.rejects(() => verifyAccessToken(validId, jwks, { issuer, audience: 'core-api', requiredType: 'at+jwt', nowSec: now }), /access_token_type_invalid/);

  const noneToken = `${Buffer.from(JSON.stringify({ alg: 'none', kid: 'key-1' })).toString('base64url')}.${Buffer.from(JSON.stringify({ iss: issuer, aud: 'core-api', exp: now + 300 })).toString('base64url')}.${'A'.repeat(40)}`;
  await assert.rejects(() => verifyAccessToken(noneToken, jwks, { issuer, audience: 'core-api', nowSec: now }), /jwt_alg_rejected/);

  const unknownKid = key.signJwt({ alg: 'RS256', typ: 'at+jwt', kid: 'unknown-kid' }, { iss: issuer, aud: 'core-api', exp: now + 300 });
  await assert.rejects(() => verifyAccessToken(unknownKid, jwks, { issuer, audience: 'core-api', requiredType: 'at+jwt', nowSec: now }), /jwt_unknown_kid/);

  const multiAud = key.signJwt({ alg: 'RS256', typ: 'at+jwt', kid: 'key-1' }, { iss: issuer, aud: ['core-api', 'backend-api'], exp: now + 300 });
  await assert.rejects(() => verifyAccessToken(multiAud, jwks, { issuer, audience: 'core-api', requiredType: 'at+jwt', nowSec: now }), /jwt_audience_mismatch/);

  const wrongAud = key.signJwt({ alg: 'RS256', typ: 'at+jwt', kid: 'key-1' }, { iss: issuer, aud: 'core-browser', exp: now + 300 });
  await assert.rejects(() => verifyAccessToken(wrongAud, jwks, { issuer, audience: 'core-api', requiredType: 'at+jwt', nowSec: now }), /jwt_audience_mismatch/);

  const expired = key.signJwt({ alg: 'RS256', typ: 'at+jwt', kid: 'key-1' }, { iss: issuer, aud: 'core-api', exp: now - 100 });
  await assert.rejects(() => verifyAccessToken(expired, jwks, { issuer, audience: 'core-api', requiredType: 'at+jwt', nowSec: now }), /jwt_expired/);
});

test('OIDC PKCE S256 login, anti-fixation, CSRF, audience isolation, refresh rotation, logout, expiry, and Security outage', async () => {
  const key = makeRsaJwk('sec-k1');
  const clientSecret = 'synthetic-oidc-client-secret-value';
  let securityDown = false;
  let lastCodeChallenge = '';
  let lastNonce = '';
  let refreshCounter = 0;
  const revokedTokens: string[] = [];
  const coreAuthHeaders: string[] = [];
  const backendAuthHeaders: string[] = [];
  let clockMs = Date.now();

  let secPort = 0;
  const secServer = http.createServer(async (req, res) => {
    if (securityDown) { res.writeHead(503, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'down' })); return; }
    const issuer = `http://127.0.0.1:${secPort}/realms/booeluo`;
    if (req.url === '/realms/booeluo/.well-known/openid-configuration') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        issuer,
        authorization_endpoint: `${issuer}/protocol/openid-connect/auth`,
        token_endpoint: `${issuer}/protocol/openid-connect/token`,
        jwks_uri: `${issuer}/protocol/openid-connect/certs`,
        end_session_endpoint: `${issuer}/protocol/openid-connect/logout`,
        revocation_endpoint: `${issuer}/protocol/openid-connect/revoke`,
      }));
      return;
    }
    if (req.url === '/realms/booeluo/protocol/openid-connect/certs') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ keys: [key.jwk] }));
      return;
    }
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
    const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
    if (req.url === '/realms/booeluo/protocol/openid-connect/revoke') {
      revokedTokens.push(form.get('token') ?? '');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{}');
      return;
    }
    if (req.url === '/realms/booeluo/protocol/openid-connect/token') {
      const expectedAuth = 'Basic ' + Buffer.from(`frontend-gateway:${clientSecret}`).toString('base64');
      assert.equal(req.headers.authorization, expectedAuth);
      const nowSec = Math.floor(clockMs / 1000);
      if (form.get('grant_type') === 'authorization_code') {
        const verifier = form.get('code_verifier') ?? '';
        const computed = createHash('sha256').update(verifier, 'ascii').digest('base64url');
        assert.equal(computed, lastCodeChallenge);
        const idToken = key.signJwt({ alg: 'RS256', typ: 'JWT', kid: key.kid }, {
          iss: issuer, sub: 'user-42', aud: 'frontend-gateway', nonce: lastNonce, iat: nowSec, exp: nowSec + 300, acr: 'aal2', preferred_username: 'alice', name: 'Alice',
        });
        const coreAccess = key.signJwt({ alg: 'RS256', typ: 'at+jwt', kid: key.kid }, {
          iss: issuer, sub: 'user-42', aud: 'core-api', client_id: 'frontend-gateway', scope: 'openid core.registry.read core.registry.use', jti: 'jti-1', iat: nowSec, exp: nowSec + 300, acr: 'aal2',
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ access_token: coreAccess, id_token: idToken, refresh_token: 'refresh-token-1', token_type: 'Bearer', expires_in: 300 }));
        return;
      }
      if (form.get('grant_type') === 'refresh_token') {
        refreshCounter++;
        const coreAccess = key.signJwt({ alg: 'RS256', typ: 'at+jwt', kid: key.kid }, {
          iss: issuer, sub: 'user-42', aud: 'core-api', client_id: 'frontend-gateway', scope: 'openid core.registry.read core.registry.use', jti: `jti-ref-${refreshCounter}`, iat: nowSec, exp: nowSec + 300, acr: 'aal2',
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ access_token: coreAccess, refresh_token: `refresh-token-${refreshCounter + 1}`, token_type: 'Bearer', expires_in: 300 }));
        return;
      }
    }
    res.writeHead(404); res.end();
  });

  const coreServer = http.createServer((req, res) => {
    if (req.headers.authorization) coreAuthHeaders.push(req.headers.authorization);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.url === '/core/v1/readiness') { res.end(JSON.stringify({ status: 'ok' })); return; }
    if (req.url === '/core/v1/capabilities') {
      res.end(JSON.stringify({ version: '1', authentication_configured: true, resource_registry: true, registry_snapshots: true, service_delegation: false, ingestion: false }));
      return;
    }
    if (req.url === '/core/v1/resources') {
      res.end(JSON.stringify({ items: [{ id: 1, kind: 'model', name: 'core-model', state: 'active', generation: 1, active_revision_id: 2 }], next: null }));
      return;
    }
    res.writeHead(404); res.end(JSON.stringify({ error: { code: 'not_found' } }));
  });

  const backendServer = http.createServer((req, res) => {
    if (req.headers.authorization) backendAuthHeaders.push(req.headers.authorization);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.url === '/health/live') { res.end(JSON.stringify({ status: 'ok' })); return; }
    if (req.url === '/health/ready') { res.end(JSON.stringify({ status: 'ready' })); return; }
    res.end(JSON.stringify({ jobs: [] }));
  });

  secPort = await listen(secServer);
  const corePort = await listen(coreServer);
  const backendPort = await listen(backendServer);

  let bffPort = 0;
  let bff!: ReturnType<typeof createMultiServiceBff>;
  const bffServer = http.createServer((req, res) => {
    if (!bff.handle(req, res)) { res.writeHead(404); res.end(); }
  });
  bffPort = await listen(bffServer);
  const issuer = `http://127.0.0.1:${secPort}/realms/booeluo`;
  const origin = `http://127.0.0.1:${bffPort}`;

  bff = createMultiServiceBff({
    publicOrigin: new URL(origin),
    trustedProxyMode: 'loopback-proxy',
    core: { url: new URL(`http://127.0.0.1:${corePort}`), tls: {} },
    backend: { url: new URL(`http://127.0.0.1:${backendPort}`), tls: {} },
    oidc: {
      issuer,
      clientId: 'frontend-gateway',
      clientSecret,
      redirectUri: `${origin}/auth/callback`,
      postLogoutRedirectUri: `${origin}/posts`,
      scopes: ['openid', 'core.registry.read', 'core.registry.use'],
      coreAudience: 'core-api',
      backendAudience: null,
      requireRfc9068AccessToken: true,
    },
    sessionIdleTimeoutMs: 900_000,
    sessionAbsoluteTimeoutMs: 7_200_000,
    adminWritesEnabled: false,
  }, { now: () => clockMs });

  try {
    // Seed a pre-existing session to prove anti-session-fixation regeneration on login.
    const preSession = bff.store!.createAuthenticatedSession({
      user: { sub: 'old-user', preferredUsername: 'old', name: 'Old', acr: 'aal1', authTime: null },
      coreToken: null,
    });
    const oldSidCookie = `booeluo_sid=${preSession.session.id}`;

    // 1. Start login -> PKCE S256 redirect + HttpOnly tx cookie.
    const loginRes = await rawRequest(bffPort, '/auth/login?return_to=/system', { headers: { Cookie: oldSidCookie } });
    assert.equal(loginRes.status, 302);
    const authUrl = new URL(loginRes.headers.location!);
    assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(authUrl.searchParams.get('acr_values'), null);

    // 1b. Explicit step-up / acr_values=aal2 support and fail-closed validation.
    const stepUpRes = await rawRequest(bffPort, '/auth/login?step_up=1&return_to=/ai-providers');
    assert.equal(stepUpRes.status, 302);
    assert.equal(new URL(stepUpRes.headers.location!).searchParams.get('acr_values'), 'aal2');
    const acrRes = await rawRequest(bffPort, '/auth/login?acr_values=aal2&return_to=/ai-providers');
    assert.equal(acrRes.status, 302);
    assert.equal(new URL(acrRes.headers.location!).searchParams.get('acr_values'), 'aal2');
    const badAcrRes = await rawRequest(bffPort, '/auth/login?acr_values=aal99');
    assert.equal(badAcrRes.status, 400);
    assert.ok(badAcrRes.body.includes('invalid_acr_values'));
    const state = authUrl.searchParams.get('state')!;
    lastCodeChallenge = authUrl.searchParams.get('code_challenge')!;
    lastNonce = authUrl.searchParams.get('nonce')!;
    const txCookies = extractCookies(loginRes.headers['set-cookie']);
    assert.ok(txCookies.booeluo_tx);
    const txCookieHeader = `booeluo_tx=${txCookies.booeluo_tx}; ${oldSidCookie}`;

    // 2. Callback with wrong RFC 9207 iss rejects without consuming valid flow? Wait: checks iss first!
    const badIss = await rawRequest(bffPort, `/auth/callback?code=c1&state=${encodeURIComponent(state)}&iss=${encodeURIComponent('https://evil.example/realms/x')}`, { headers: { Cookie: txCookieHeader } });
    assert.equal(badIss.status, 400);
    assert.ok(badIss.body.includes('oidc_issuer_mismatch'));

    // 3. Callback with missing binding cookie fails (login CSRF blocked) — test with fresh login so state isn't spent.
    const loginRes2 = await rawRequest(bffPort, '/auth/login?return_to=/posts');
    const state2 = new URL(loginRes2.headers.location!).searchParams.get('state')!;
    const missingBind = await rawRequest(bffPort, `/auth/callback?code=c1&state=${encodeURIComponent(state2)}&iss=${encodeURIComponent(issuer)}`);
    assert.equal(missingBind.status, 400);
    assert.ok(missingBind.body.includes('oidc_state_invalid'));

    // 4. Valid callback -> exchanges code + PKCE verifier, verifies RS256 ID & at+jwt Core token, rotates session ID!
    const cbRes = await rawRequest(bffPort, `/auth/callback?code=good-code&state=${encodeURIComponent(state)}&iss=${encodeURIComponent(issuer)}`, { headers: { Cookie: txCookieHeader } });
    assert.equal(cbRes.status, 302);
    assert.equal(cbRes.headers.location, '/system');
    const newCookies = extractCookies(cbRes.headers['set-cookie']);
    assert.ok(newCookies.booeluo_sid && newCookies.booeluo_sid !== preSession.session.id, 'session ID must be regenerated on login');
    const sidCookie = `booeluo_sid=${newCookies.booeluo_sid}`;

    // Old pre-fixation session ID is gone.
    const oldSessionCheck = await rawRequest(bffPort, '/auth/session', { headers: { Cookie: oldSidCookie } });
    assert.equal(JSON.parse(oldSessionCheck.body).authenticated, false);

    // Replaying the same state fails closed (single-use consumption).
    const replayRes = await rawRequest(bffPort, `/auth/callback?code=good-code&state=${encodeURIComponent(state)}&iss=${encodeURIComponent(issuer)}`, { headers: { Cookie: txCookieHeader } });
    assert.equal(replayRes.status, 400);

    // 5. /auth/session exposes zero raw tokens or client secrets.
    const sessRes = await rawRequest(bffPort, '/auth/session', { headers: { Cookie: sidCookie } });
    assert.equal(sessRes.status, 200);
    const sessJson = JSON.parse(sessRes.body);
    assert.equal(sessJson.authenticated, true);
    assert.equal(sessJson.user.sub, 'user-42');
    assert.equal(sessJson.audiences.core.available, true);
    assert.equal(sessJson.audiences.backend.available, false);
    assert.ok(sessJson.csrf_token && typeof sessJson.csrf_token === 'string');
    for (const secret of [clientSecret, 'refresh-token-1', 'eyJhbGciOiJSUzI1NiI']) {
      assert.ok(!sessRes.body.includes(secret), `raw secret/token must not leak in /auth/session: ${secret}`);
    }

    // 6. Core route succeeds with Core-only Bearer token; Backend route NEVER receives Core token!
    const coreRes = await rawRequest(bffPort, '/core/v1/resources', { headers: { Cookie: sidCookie } });
    assert.equal(coreRes.status, 200);
    assert.equal(coreAuthHeaders.length, 1);
    assert.ok(coreAuthHeaders[0]!.startsWith('Bearer '));

    const backendRes = await rawRequest(bffPort, '/v1/jobs', { headers: { Cookie: sidCookie } });
    assert.equal(backendRes.status, 503);
    assert.ok(backendRes.body.includes('backend_audience_unavailable'));
    assert.equal(backendAuthHeaders.length, 0, 'Core-only token must NEVER be forwarded to Backend');

    // 7. CSRF & Origin enforcement on refresh and logout.
    const noCsrfRefresh = await rawRequest(bffPort, '/auth/refresh', { method: 'POST', headers: { Cookie: sidCookie, Origin: origin } });
    assert.equal(noCsrfRefresh.status, 403);
    assert.ok(noCsrfRefresh.body.includes('csrf_invalid'));

    const wrongOriginRefresh = await rawRequest(bffPort, '/auth/refresh', { method: 'POST', headers: { Cookie: sidCookie, Origin: 'http://evil.example', 'X-CSRF-Token': sessJson.csrf_token } });
    assert.equal(wrongOriginRefresh.status, 403);

    // Concurrent single-flight refresh rotation calls token endpoint only once!
    const [ref1, ref2] = await Promise.all([
      rawRequest(bffPort, '/auth/refresh', { method: 'POST', headers: { Cookie: sidCookie, Origin: origin, 'X-CSRF-Token': sessJson.csrf_token } }),
      rawRequest(bffPort, '/auth/refresh', { method: 'POST', headers: { Cookie: sidCookie, Origin: origin, 'X-CSRF-Token': sessJson.csrf_token } }),
    ]);
    assert.equal(ref1.status, 200);
    assert.equal(ref2.status, 200);
    assert.equal(refreshCounter, 1, 'concurrent refreshes must share one single-flight rotation');

    // 8. Security outage blocks new login truthfully while Core readiness stays online.
    securityDown = true;
    const blockedLogin = await rawRequest(bffPort, '/auth/login?return_to=/posts');
    assert.equal(blockedLogin.status, 503);
    assert.ok(blockedLogin.body.includes('security_unavailable'));
    const readinessDuringSecOutage = JSON.parse((await rawRequest(bffPort, '/v1/frontend/readiness')).body);
    assert.equal(readinessDuringSecOutage.security.state, 'offline');
    assert.equal(readinessDuringSecOutage.core.state, 'online');
    assert.equal(readinessDuringSecOutage.backend.state, 'online');
    securityDown = false;

    // 9. Logout requires CSRF, revokes refresh token, terminates session, expires cookie.
    const badLogout = await rawRequest(bffPort, '/auth/logout', { method: 'POST', headers: { Cookie: sidCookie, Origin: origin, 'X-CSRF-Token': 'wrong' } });
    assert.equal(badLogout.status, 403);
    const goodLogout = await rawRequest(bffPort, '/auth/logout', { method: 'POST', headers: { Cookie: sidCookie, Origin: origin, 'X-CSRF-Token': sessJson.csrf_token } });
    assert.equal(goodLogout.status, 200);
    assert.equal(JSON.parse(goodLogout.body).logged_out, true);
    assert.ok(revokedTokens.includes('refresh-token-2'));
    const afterLogoutCore = await rawRequest(bffPort, '/core/v1/resources', { headers: { Cookie: sidCookie } });
    assert.equal(afterLogoutCore.status, 401);

    // 10. Session idle timeout expires session cleanly.
    const timed = bff.store!.createAuthenticatedSession({
      user: { sub: 'user-99', preferredUsername: 'bob', name: 'Bob', acr: 'aal1', authTime: null },
      coreToken: null,
    });
    assert.ok(bff.store!.getSession(`booeluo_sid=${timed.session.id}`, false));
    clockMs += 901_000;
    assert.equal(bff.store!.getSession(`booeluo_sid=${timed.session.id}`, false), null);
  } finally {
    await Promise.all([closeServer(bffServer), closeServer(secServer), closeServer(coreServer), closeServer(backendServer)]);
  }
});

test('BffSessionStore enforces distinct Core and Backend audiences structurally', () => {
  assert.throws(() => new BffSessionStore({ secureCookie: true, coreAudience: 'core-api', backendAudience: 'core-api' }), /must be distinct/);
  const store = new BffSessionStore({ secureCookie: true, coreAudience: 'core-api', backendAudience: 'backend-api', now: () => 1000 });
  assert.equal(store.sessionCookieName, '__Host-booeluo_sid');
  const { session, sessionCookieHeader } = store.createAuthenticatedSession({
    user: { sub: 'u1', preferredUsername: null, name: null, acr: 'aal1', authTime: null },
    coreToken: { token: 'core-jwt', audience: 'core-api', scopes: ['core.registry.read'], expiresAtMs: 60_000, acr: 'aal1' },
    backendToken: { token: 'backend-jwt', audience: 'backend-api', scopes: ['backend.jobs.read'], expiresAtMs: 60_000, acr: 'aal1' },
  });
  assert.ok(sessionCookieHeader.includes('Secure') && sessionCookieHeader.includes('HttpOnly') && sessionCookieHeader.includes('SameSite=Lax'));
  assert.equal(store.getServiceToken(session, 'core')?.token, 'core-jwt');
  assert.equal(store.getServiceToken(session, 'backend')?.token, 'backend-jwt');
  assert.notEqual(store.getServiceToken(session, 'core')?.token, store.getServiceToken(session, 'backend')?.token);
});

test('a localhost issuer and browser endpoints keep their host while back-channel calls use the peer name', async () => {
  const realm = 'https://localhost:18443/realms/booeluo';
  const peer = 'https://security-keycloak:8443/realms/booeluo';
  const config = loadBffConfig(3000, process.cwd(), {
    BOOELUO_CORE_URL: 'https://core.internal:8443',
    BOOELUO_SECURITY_ISSUER: realm,
    BOOELUO_SECURITY_AUTH_URL: `${realm}/protocol/openid-connect/auth`,
    BOOELUO_SECURITY_END_SESSION_URL: `${realm}/protocol/openid-connect/logout`,
    BOOELUO_SECURITY_TOKEN_URL: `${peer}/protocol/openid-connect/token`,
    BOOELUO_SECURITY_JWKS_URL: `${peer}/protocol/openid-connect/certs`,
    BOOELUO_OIDC_CLIENT_ID: 'frontend-gateway',
    BOOELUO_OIDC_BACKEND_AUDIENCE: 'backend-api',
  });
  assert.ok(config?.oidc);
  // Compared byte for byte with the discovery document, the callback and every token.
  assert.equal(config.oidc.issuer, realm);
  assert.ok(config.oidc.backendScopes?.includes('backend.jobs.admin'));
  const endpoints = await new OidcBffClient(config.oidc, new BffSessionStore({ secureCookie: true, coreAudience: 'core-api', backendAudience: 'backend-api' })).resolveEndpoints();
  // Keycloak sets its login cookies on the issuer's host.
  assert.equal(endpoints.authorizationEndpoint.origin, 'https://localhost:18443');
  assert.equal(endpoints.endSessionEndpoint?.origin, 'https://localhost:18443');
  assert.equal(endpoints.tokenEndpoint.origin, 'https://security-keycloak:8443');
  assert.equal(endpoints.jwksUri.origin, 'https://security-keycloak:8443');
});

test('login with explicit endpoints fails closed with 503 while Security is down', async () => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"keys":[]}');
  });
  const base = `http://127.0.0.1:${await listen(server)}/realms/booeluo`;
  const client = new OidcBffClient({
    issuer: base, clientId: 'frontend-gateway', redirectUri: 'https://127.0.0.1:18446/auth/callback',
    scopes: ['openid'], coreAudience: 'core-api',
    explicitEndpoints: { authorizationEndpoint: `${base}/auth`, tokenEndpoint: `${base}/token`, jwksUri: `${base}/certs` },
  }, new BffSessionStore({ secureCookie: true, coreAudience: 'core-api', backendAudience: null }));
  assert.ok((await client.beginLogin('/posts')).authorizationUrl.startsWith(`${base}/auth?`));
  await closeServer(server);
  await assert.rejects(client.beginLogin('/posts'), { code: 'security_unavailable', status: 503 });
});
