import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { generateKeyPairSync, createSign } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { OidcBffClient, OidcError } from '../../packages/auth/oidc.ts';
import { BffSessionStore } from '../../packages/auth/session.ts';
import { loadBffConfig } from '../../scripts/bff/config.ts';
import { classifyCoreRoute } from '../../scripts/bff/core-policy.ts';

function b64u(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function signJwt(header: Record<string, unknown>, payload: Record<string, unknown>, privateKeyPem: string): string {
  const signingInput = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(payload))}`;
  const sig = createSign('RSA-SHA256').update(signingInput).end().sign(privateKeyPem);
  return `${signingInput}.${b64u(sig)}`;
}

async function withMockOidc(
  handler: (reqUrl: string, form: URLSearchParams, privPem: string, baseUrl: string) => { status: number; body: Record<string, unknown> },
  fn: (ctx: { baseUrl: string; client: OidcBffClient; store: BffSessionStore; privPem: string }) => Promise<void>,
): Promise<void> {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  let baseUrl = '';
  const srv = createServer((req, res) => {
    let raw = '';
    req.on('data', chunk => { raw += chunk; });
    req.on('end', () => {
      const result = handler(req.url ?? '', new URLSearchParams(raw), privPem, baseUrl);
      res.writeHead(result.status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(result.body));
    });
  });
  await new Promise<void>(resolve => srv.listen(0, '127.0.0.1', resolve));
  const port = (srv.address() as { port: number }).port;
  baseUrl = `http://127.0.0.1:${port}`;
  try {
    const store = new BffSessionStore({ secureCookie: false, coreAudience: 'core-api', backendAudience: 'backend-api' });
    const client = new OidcBffClient({
      issuer: `${baseUrl}/realms/booeluo`,
      clientId: 'frontend-gateway',
      clientSecret: 'test-secret',
      redirectUri: 'https://127.0.0.1:18446/auth/callback',
      scopes: ['openid', 'core-api-audience', 'core.registry.read', 'core.uploads.write'],
      backendScopes: ['openid', 'backend-api-audience', 'backend.jobs.read', 'backend.jobs.write', 'backend.admin'],
      coreAudience: 'core-api',
      backendAudience: 'backend-api',
      explicitEndpoints: {
        authorizationEndpoint: `${baseUrl}/realms/booeluo/protocol/openid-connect/auth`,
        tokenEndpoint: `${baseUrl}/realms/booeluo/protocol/openid-connect/token`,
        jwksUri: `${baseUrl}/realms/booeluo/protocol/openid-connect/certs`,
        revocationEndpoint: `${baseUrl}/realms/booeluo/protocol/openid-connect/revoke`,
      },
      jwksOverride: { getKey: async (kid: string) => { if (kid !== 'k1') throw new Error('unknown kid'); return publicKey; } },
    }, store);
    await fn({ baseUrl, client, store, privPem });
  } finally {
    srv.close();
  }
}

describe('BFF two-step PKCE dual-audience flow, standalone HTTPS config, and Core v1.2 policy', () => {
  it('completes step 1 -> step 2 silent prompt=none flow and revokes both refresh tokens on logout', async () => {
    let lastNonce = '';
    const revokedTokens: string[] = [];
    await withMockOidc((reqUrl, form, privPem, baseUrl) => {
      const now = Math.floor(Date.now() / 1000);
      if (reqUrl.endsWith('/revoke')) {
        const tok = form.get('token');
        if (tok) revokedTokens.push(tok);
        return { status: 200, body: {} };
      }
      const code = form.get('code');
      if (code === 'code-core') {
        const idToken = signJwt({ alg: 'RS256', typ: 'JWT', kid: 'k1' }, {
          iss: `${baseUrl}/realms/booeluo`, sub: 'user-1', sid: 'sid-abc', aud: 'frontend-gateway',
          nonce: lastNonce, iat: now - 5, exp: now + 300, acr: 'aal2',
        }, privPem);
        const coreToken = signJwt({ alg: 'RS256', typ: 'at+jwt', kid: 'k1' }, {
          iss: `${baseUrl}/realms/booeluo`, sub: 'user-1', sid: 'sid-abc', aud: 'core-api',
          client_id: 'frontend-gateway', scope: 'openid core.registry.read core.uploads.write',
          jti: 'jti-core-1', iat: now - 5, exp: now + 240, acr: 'aal2',
        }, privPem);
        return { status: 200, body: { id_token: idToken, access_token: coreToken, refresh_token: 'rt-core-1' } };
      }
      if (code === 'code-backend') {
        const idToken = signJwt({ alg: 'RS256', typ: 'JWT', kid: 'k1' }, {
          iss: `${baseUrl}/realms/booeluo`, sub: 'user-1', sid: 'sid-abc', aud: 'frontend-gateway',
          nonce: lastNonce, iat: now - 5, exp: now + 300, acr: 'aal2',
        }, privPem);
        const backendToken = signJwt({ alg: 'RS256', typ: 'at+jwt', kid: 'k1' }, {
          iss: `${baseUrl}/realms/booeluo`, sub: 'user-1', sid: 'sid-abc', aud: 'backend-api',
          client_id: 'frontend-gateway', scope: 'openid backend.jobs.read backend.jobs.write backend.admin',
          jti: 'jti-backend-1', iat: now - 5, exp: now + 240, acr: 'aal2',
        }, privPem);
        return { status: 200, body: { id_token: idToken, access_token: backendToken, refresh_token: 'rt-backend-1' } };
      }
      return { status: 400, body: { error: 'invalid_grant' } };
    }, async ({ baseUrl, client, store }) => {
      // Step 1: Core authorization
      const step1 = await client.beginLogin('/posts');
      const auth1 = new URL(step1.authorizationUrl);
      assert.equal(auth1.searchParams.get('prompt'), null);
      assert.ok(auth1.searchParams.get('scope')?.includes('core-api-audience'));
      lastNonce = auth1.searchParams.get('nonce') ?? '';
      const tx1Cookie = step1.txCookieHeader.split(';')[0]!;
      const cb1 = await client.completeCallback(new URLSearchParams({
        code: 'code-core',
        state: auth1.searchParams.get('state') ?? '',
        iss: `${baseUrl}/realms/booeluo`,
      }), tx1Cookie);
      assert.equal(cb1.nextRedirect, '/auth/login/backend?return_to=%2Fposts');
      assert.equal(cb1.session.coreToken?.audience, 'core-api');
      assert.equal(cb1.session.backendToken, null);
      assert.equal(cb1.session.coreRefreshToken, 'rt-core-1');
      assert.ok(cb1.sessionCookieHeader);
      const sidCookie = cb1.sessionCookieHeader!.split(';')[0]!;

      // Step 2: Silent prompt=none Backend authorization
      const step2 = await client.beginBackendLogin(cb1.session, '/posts');
      const auth2 = new URL(step2.authorizationUrl);
      assert.equal(auth2.searchParams.get('prompt'), 'none');
      assert.equal(auth2.searchParams.get('acr_values'), 'aal2');
      assert.ok(auth2.searchParams.get('scope')?.includes('backend-api-audience'));
      lastNonce = auth2.searchParams.get('nonce') ?? '';
      const tx2Cookie = step2.txCookieHeader.split(';')[0]!;
      const cb2 = await client.completeCallback(new URLSearchParams({
        code: 'code-backend',
        state: auth2.searchParams.get('state') ?? '',
        iss: `${baseUrl}/realms/booeluo`,
      }), `${sidCookie}; ${tx2Cookie}`);
      assert.equal(cb2.nextRedirect, null);
      assert.equal(cb2.returnTo, '/posts');
      assert.equal(cb2.session.coreToken?.audience, 'core-api');
      assert.equal(cb2.session.backendToken?.audience, 'backend-api');
      assert.notEqual(cb2.session.coreToken?.token, cb2.session.backendToken?.token);
      assert.equal(cb2.session.coreRefreshToken, 'rt-core-1');
      assert.equal(cb2.session.backendRefreshToken, 'rt-backend-1');

      const summary = store.summarize(cb2.session, 'ready', true);
      assert.equal(summary.audiences.core.available, true);
      assert.equal(summary.audiences.backend.available, true);

      // Logout revokes BOTH refresh tokens via RFC 7009 and deletes the session
      await client.logout(cb2.session);
      assert.deepEqual(revokedTokens.sort(), ['rt-backend-1', 'rt-core-1']);
      assert.equal(store.getSession(sidCookie, false), null);
    });
  });

  it('rejects sub or sid mismatch on step 2 callback', async () => {
    let lastNonce = '';
    let step2Mode: 'bad-sub' | 'bad-sid' = 'bad-sub';
    await withMockOidc((_reqUrl, form, privPem, baseUrl) => {
      const now = Math.floor(Date.now() / 1000);
      const code = form.get('code');
      if (code === 'code-core') {
        const idToken = signJwt({ alg: 'RS256', typ: 'JWT', kid: 'k1' }, {
          iss: `${baseUrl}/realms/booeluo`, sub: 'user-1', sid: 'sid-1', aud: 'frontend-gateway',
          nonce: lastNonce, iat: now - 5, exp: now + 300, acr: 'aal1',
        }, privPem);
        const coreToken = signJwt({ alg: 'RS256', typ: 'at+jwt', kid: 'k1' }, {
          iss: `${baseUrl}/realms/booeluo`, sub: 'user-1', sid: 'sid-1', aud: 'core-api',
          client_id: 'frontend-gateway', scope: 'openid core.registry.read',
          jti: 'jti-core-1', iat: now - 5, exp: now + 240, acr: 'aal1',
        }, privPem);
        return { status: 200, body: { id_token: idToken, access_token: coreToken, refresh_token: 'rt-c' } };
      }
      const sub = step2Mode === 'bad-sub' ? 'user-other' : 'user-1';
      const sid = step2Mode === 'bad-sid' ? 'sid-other' : 'sid-1';
      const idToken = signJwt({ alg: 'RS256', typ: 'JWT', kid: 'k1' }, {
        iss: `${baseUrl}/realms/booeluo`, sub, sid, aud: 'frontend-gateway',
        nonce: lastNonce, iat: now - 5, exp: now + 300, acr: 'aal1',
      }, privPem);
      const backendToken = signJwt({ alg: 'RS256', typ: 'at+jwt', kid: 'k1' }, {
        iss: `${baseUrl}/realms/booeluo`, sub, sid, aud: 'backend-api',
        client_id: 'frontend-gateway', scope: 'openid backend.jobs.read',
        jti: 'jti-be-1', iat: now - 5, exp: now + 240, acr: 'aal1',
      }, privPem);
      return { status: 200, body: { id_token: idToken, access_token: backendToken, refresh_token: 'rt-b' } };
    }, async ({ baseUrl, client }) => {
      const s1 = await client.beginLogin('/posts');
      const a1 = new URL(s1.authorizationUrl);
      lastNonce = a1.searchParams.get('nonce') ?? '';
      const cb1 = await client.completeCallback(new URLSearchParams({
        code: 'code-core', state: a1.searchParams.get('state') ?? '', iss: `${baseUrl}/realms/booeluo`,
      }), s1.txCookieHeader.split(';')[0]!);
      const sidCookie = cb1.sessionCookieHeader!.split(';')[0]!;

      // Reject sub mismatch
      step2Mode = 'bad-sub';
      const s2a = await client.beginBackendLogin(cb1.session, '/posts');
      const a2a = new URL(s2a.authorizationUrl);
      lastNonce = a2a.searchParams.get('nonce') ?? '';
      await assert.rejects(
        () => client.completeCallback(new URLSearchParams({
          code: 'code-backend', state: a2a.searchParams.get('state') ?? '', iss: `${baseUrl}/realms/booeluo`,
        }), `${sidCookie}; ${s2a.txCookieHeader.split(';')[0]!}`),
        (err: unknown) => err instanceof OidcError && err.code === 'token_subject_mismatch',
      );

      // Reject sid mismatch
      step2Mode = 'bad-sid';
      const s2b = await client.beginBackendLogin(cb1.session, '/posts');
      const a2b = new URL(s2b.authorizationUrl);
      lastNonce = a2b.searchParams.get('nonce') ?? '';
      await assert.rejects(
        () => client.completeCallback(new URLSearchParams({
          code: 'code-backend', state: a2b.searchParams.get('state') ?? '', iss: `${baseUrl}/realms/booeluo`,
        }), `${sidCookie}; ${s2b.txCookieHeader.split(';')[0]!}`),
        (err: unknown) => err instanceof OidcError && err.code === 'token_session_mismatch',
      );
      assert.equal(cb1.session.backendToken, null);
    });
  });

  it('keeps valid Core session when step 2 prompt=none returns interaction_required', async () => {
    let lastNonce = '';
    await withMockOidc((_reqUrl, _form, privPem, baseUrl) => {
      const now = Math.floor(Date.now() / 1000);
      const idToken = signJwt({ alg: 'RS256', typ: 'JWT', kid: 'k1' }, {
        iss: `${baseUrl}/realms/booeluo`, sub: 'user-1', sid: 'sid-1', aud: 'frontend-gateway',
        nonce: lastNonce, iat: now - 5, exp: now + 300, acr: 'aal1',
      }, privPem);
      const coreToken = signJwt({ alg: 'RS256', typ: 'at+jwt', kid: 'k1' }, {
        iss: `${baseUrl}/realms/booeluo`, sub: 'user-1', sid: 'sid-1', aud: 'core-api',
        client_id: 'frontend-gateway', scope: 'openid core.registry.read',
        jti: 'jti-core-1', iat: now - 5, exp: now + 240, acr: 'aal1',
      }, privPem);
      return { status: 200, body: { id_token: idToken, access_token: coreToken, refresh_token: 'rt-c' } };
    }, async ({ baseUrl, client, store }) => {
      const s1 = await client.beginLogin('/posts');
      const a1 = new URL(s1.authorizationUrl);
      lastNonce = a1.searchParams.get('nonce') ?? '';
      const cb1 = await client.completeCallback(new URLSearchParams({
        code: 'code-core', state: a1.searchParams.get('state') ?? '', iss: `${baseUrl}/realms/booeluo`,
      }), s1.txCookieHeader.split(';')[0]!);
      const sidCookie = cb1.sessionCookieHeader!.split(';')[0]!;

      const s2 = await client.beginBackendLogin(cb1.session, '/posts');
      const a2 = new URL(s2.authorizationUrl);
      const cb2 = await client.completeCallback(new URLSearchParams({
        error: 'interaction_required',
        state: a2.searchParams.get('state') ?? '',
      }), `${sidCookie}; ${s2.txCookieHeader.split(';')[0]!}`);

      assert.equal(cb2.returnTo, '/posts');
      assert.equal(cb2.nextRedirect, null);
      const summary = store.summarize(cb2.session, 'ready', true);
      assert.equal(summary.authenticated, true);
      assert.equal(summary.audiences.core.available, true);
      assert.equal(summary.audiences.backend.available, false);
      assert.equal(summary.audiences.backend.reason, 'interaction_required');
    });
  });

  it('validates standalone HTTPS listener config and Core v1.2 routes', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'bff-https-'));
    try {
      const cert = path.join(dir, 'srv.crt');
      const key = path.join(dir, 'srv.key');
      writeFileSync(cert, '-----BEGIN CERTIFICATE-----\ntest\n-----END CERTIFICATE-----\n', { mode: 0o600 });
      writeFileSync(key, '-----BEGIN PRIVATE KEY-----\ntest\n-----END PRIVATE KEY-----\n', { mode: 0o600 });

      const cfg = loadBffConfig(18446, process.cwd(), {
        BOOELUO_BFF_LISTEN_MODE: 'https',
        BOOELUO_BFF_LISTEN_HOST: '127.0.0.1',
        BOOELUO_BFF_LISTEN_PORT: '18446',
        BOOELUO_BFF_TLS_CERT_FILE: cert,
        BOOELUO_BFF_TLS_KEY_FILE: key,
        BOOELUO_CORE_URL: 'https://127.0.0.1:18444',
      });
      assert.equal(cfg?.listenMode, 'https');
      assert.equal(cfg?.httpsListener?.port, 18446);
      assert.equal(cfg?.publicOrigin.origin, 'https://127.0.0.1:18446');

      const ing = classifyCoreRoute('POST', '/core/v1/ingestions');
      assert.equal(ing.kind, 'allow');
      const orig = classifyCoreRoute('GET', '/core/v1/posts/42/original');
      assert.equal(orig.kind, 'allow');
      const regWrite = classifyCoreRoute('POST', '/core/v1/resources');
      assert.equal(regWrite.kind, 'allow');
      if (regWrite.kind === 'allow') assert.equal(regWrite.route.requiredScope, 'core.registry.write');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
