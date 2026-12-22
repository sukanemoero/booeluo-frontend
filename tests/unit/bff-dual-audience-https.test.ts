import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { generateKeyPairSync, createSign } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { OidcBffClient } from '../../packages/auth/oidc.ts';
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

describe('BFF dual-audience token acquisition, standalone HTTPS config, and Core v1.2 policy', () => {
  it('acquires separate single-audience core-api and backend-api tokens on callback', async () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

    let lastNonce = '';
    const srv = createServer((req, res) => {
      if (req.url === '/realms/booeluo/protocol/openid-connect/token' && req.method === 'POST') {
        let raw = '';
        req.on('data', chunk => { raw += chunk; });
        req.on('end', () => {
          const form = new URLSearchParams(raw);
          const now = Math.floor(Date.now() / 1000);
          const grant = form.get('grant_type');
          if (grant === 'authorization_code') {
            const idToken = signJwt({ alg: 'RS256', typ: 'JWT', kid: 'k1' }, {
              iss: `${baseUrl}/realms/booeluo`, sub: 'user-1', aud: 'frontend-gateway',
              nonce: lastNonce, iat: now - 5, exp: now + 300, acr: 'aal2',
            }, privPem);
            const coreToken = signJwt({ alg: 'RS256', typ: 'at+jwt', kid: 'k1' }, {
              iss: `${baseUrl}/realms/booeluo`, sub: 'user-1', aud: 'core-api',
              client_id: 'frontend-gateway', scope: 'openid core.registry.read core.uploads.write',
              jti: 'jti-core-1', iat: now - 5, exp: now + 240, acr: 'aal2',
            }, privPem);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ id_token: idToken, access_token: coreToken, refresh_token: 'rt-1' }));
            return;
          }
          if (grant === 'refresh_token' && form.get('scope')?.includes('backend-api-audience')) {
            const backendToken = signJwt({ alg: 'RS256', typ: 'at+jwt', kid: 'k1' }, {
              iss: `${baseUrl}/realms/booeluo`, sub: 'user-1', aud: 'backend-api',
              client_id: 'frontend-gateway', scope: 'openid backend.jobs.read backend.jobs.write',
              jti: 'jti-backend-1', iat: now - 5, exp: now + 240, acr: 'aal2',
            }, privPem);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ access_token: backendToken, refresh_token: 'rt-2' }));
            return;
          }
          res.writeHead(400); res.end();
        });
        return;
      }
      res.writeHead(404); res.end();
    });
    await new Promise<void>(resolve => srv.listen(0, '127.0.0.1', resolve));
    const port = (srv.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;
    try {
      const store = new BffSessionStore({ secureCookie: false, coreAudience: 'core-api', backendAudience: 'backend-api' });
      const client = new OidcBffClient({
        issuer: `${baseUrl}/realms/booeluo`,
        clientId: 'frontend-gateway',
        clientSecret: 'test-secret',
        redirectUri: 'https://127.0.0.1:18446/auth/callback',
        scopes: ['openid', 'core-api-audience', 'core.registry.read', 'core.uploads.write'],
        backendScopes: ['openid', 'backend-api-audience', 'backend.jobs.read', 'backend.jobs.write'],
        coreAudience: 'core-api',
        backendAudience: 'backend-api',
        explicitEndpoints: {
          authorizationEndpoint: `${baseUrl}/realms/booeluo/protocol/openid-connect/auth`,
          tokenEndpoint: `${baseUrl}/realms/booeluo/protocol/openid-connect/token`,
          jwksUri: `${baseUrl}/realms/booeluo/protocol/openid-connect/certs`,
        },
        jwksOverride: { getKey: async (kid: string) => { if (kid !== 'k1') throw new Error('unknown kid'); return publicKey; } },
      }, store);

      const { authorizationUrl, txCookieHeader } = await client.beginLogin('/posts');
      const authUrl = new URL(authorizationUrl);
      lastNonce = authUrl.searchParams.get('nonce') ?? '';
      const txCookie = txCookieHeader.split(';')[0]!;
      const cb = await client.completeCallback(new URLSearchParams({
        code: 'code-123',
        state: authUrl.searchParams.get('state') ?? '',
        iss: `${baseUrl}/realms/booeluo`,
      }), txCookie);

      assert.equal(cb.session.coreToken?.audience, 'core-api');
      assert.equal(cb.session.backendToken?.audience, 'backend-api');
      assert.notEqual(cb.session.coreToken?.token, cb.session.backendToken?.token);
      assert.equal(cb.session.refreshToken, 'rt-2');
    } finally {
      srv.close();
    }
  });

  it('validates standalone HTTPS listener config and Core v1.2 routes', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'bff-https-'));
    try {
      const cert = path.join(dir, 'srv.crt');
      const key = path.join(dir, 'srv.key');
      writeFileSync(cert, '-----BEGIN CERTIFICATE-----\ntest\n-----END CERTIFICATE-----\n', { mode: 0o600 });
      writeFileSync(key, '-----BEGIN PRIVATE KEY-----\ntest\n-----END PRIVATE KEY-----\n', { mode: 0o600 });

      const cfg = loadBffConfig(18446, '/app', {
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
      assert.equal(regWrite.kind, 'unsupported-bearer-write');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
