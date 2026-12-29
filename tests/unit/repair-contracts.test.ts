import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateConfig, type ConfigResourceKind } from '../../src/shared/config-editor/validator.ts';
import { parseStrictJson } from '../../src/shared/config-editor/json-codec.ts';
import { formatYaml, parseStrictYaml } from '../../src/shared/config-editor/yaml-codec.ts';
import { createDraftState, discardInvalidRawChanges, switchEditorMode, updateRawText } from '../../src/shared/config-editor/state.ts';
import { BffSessionStore, OidcBffClient, StaticJwksResolver } from '../../packages/auth/index.ts';
import { verifyLogoutToken } from '../../packages/auth/jwt.ts';
import { AuthController, unconfiguredAuthSession } from '../../src/features/auth/contract.ts';
import { classifyCoreRoute, validateCoreQuery } from '../../scripts/bff/core-policy.ts';
import { bodyPolicy, classifyGatewayRoute } from '../../scripts/gateway-policy.ts';
import { parseRoute } from '../../src/app/route.ts';
import { clampSidebarWidth, DEFAULT_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH, MIN_SIDEBAR_WIDTH, readSidebarPrefs, resetSidebarPrefs, writeSidebarPrefs } from '../../src/infrastructure/preferences/theme.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.resolve(__dirname, '../fixtures/registry_contract_cases.json');

test('shared cross-language registry contract fixture (36 cases)', () => {
  const raw = JSON.parse(readFileSync(fixturePath, 'utf8')) as {
    contract_version: number;
    cases: Array<{ name: string; kind: ConfigResourceKind; valid: boolean; settings: Record<string, unknown> }>;
  };
  assert.equal(raw.contract_version, 1);
  assert.ok(raw.cases.length >= 30);
  for (const tc of raw.cases) {
    const diags = validateConfig(tc.kind, tc.settings);
    const ok = diags.length === 0;
    assert.equal(ok, tc.valid, `case ${tc.name} expected valid=${tc.valid}, got diags=${JSON.stringify(diags)}`);
  }
});

test('JSON and YAML codecs reject prototype pollution keys and round-trip tricky YAML', () => {
  const badJson = parseStrictJson('{"__proto__":{"polluted":true}}');
  assert.equal(badJson.ok, false);
  const badYaml = parseStrictYaml('constructor:\n  polluted: true\n');
  assert.equal(badYaml.ok, false);

  const tricky = {
    'a:b': '1e3',
    minus: '-foo',
    items: ['alpha', 'beta'],
  };
  const yml = formatYaml(tricky);
  const parsed = parseStrictYaml(yml);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.value['a:b'], '1e3');
    assert.equal(parsed.value.minus, '-foo');
    assert.deepEqual(parsed.value.items, ['alpha', 'beta']);
  }

  // Same-indent sequence under mapping key
  const sameIndent = parseStrictYaml('items:\n- one\n- two\n');
  assert.equal(sameIndent.ok, true);
  if (sameIndent.ok) assert.deepEqual(sameIndent.value.items, ['one', 'two']);

  // Explicit discard of invalid raw text recovers canonical state
  const d0 = createDraftState('strategy', { semantics_version: 1, timeout_seconds: 30 });
  const switched = switchEditorMode(d0, 'json');
  const broken = updateRawText(switched.state, '{invalid');
  assert.equal(broken.parseValid, false);
  const recovered = discardInvalidRawChanges(broken);
  assert.equal(recovered.parseValid, true);
  assert.equal(recovered.canonical.timeout_seconds, 30);
});

function signJwt(privateKey: ReturnType<typeof generateKeyPairSync>['privateKey'], header: Record<string, unknown>, payload: Record<string, unknown>): string {
  const h = Buffer.from(JSON.stringify(header)).toString('base64url');
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = sign('RSA-SHA256', Buffer.from(`${h}.${p}`, 'ascii'), privateKey).toString('base64url');
  return `${h}.${p}.${sig}`;
}

test('OIDC Back-Channel Logout verifies logout_token, revokes matching sessions, and rejects replay', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' });
  const jwks = new StaticJwksResolver({ keys: [{ ...jwk, kid: 'k1', alg: 'RS256', use: 'sig' }] });
  const nowSec = Math.floor(Date.now() / 1000);

  const token = signJwt(
    privateKey,
    { alg: 'RS256', kid: 'k1', typ: 'logout+jwt' },
    {
      iss: 'https://security.example/realms/booeluo',
      aud: 'booeluo-frontend',
      iat: nowSec,
      jti: 'logout-jti-1',
      sid: 'sid-abc',
      sub: 'user-1',
      events: { 'http://schemas.openid.net/event/backchannel-logout': {} },
    },
  );
  const verified = await verifyLogoutToken(token, jwks, {
    issuer: 'https://security.example/realms/booeluo',
    clientId: 'booeluo-frontend',
    nowSec,
  });
  assert.equal(verified.sid, 'sid-abc');
  assert.equal(verified.sub, 'user-1');

  const store = new BffSessionStore({ secureCookie: true, coreAudience: 'core-api', backendAudience: 'backend-api' });
  const { session: s1 } = store.createAuthenticatedSession({
    user: { sub: 'user-1', preferredUsername: 'alice', name: 'Alice', acr: 'aal1', authTime: nowSec, sid: 'sid-abc' },
    coreToken: null,
  });
  const { session: s2 } = store.createAuthenticatedSession({
    user: { sub: 'user-2', preferredUsername: 'bob', name: 'Bob', acr: 'aal1', authTime: nowSec, sid: 'sid-other' },
    coreToken: null,
  });

  const oidc = new OidcBffClient({
    issuer: 'https://security.example/realms/booeluo',
    clientId: 'booeluo-frontend',
    redirectUri: 'https://frontend.example/auth/callback',
    scopes: ['openid'],
    coreAudience: 'core-api',
    backendAudience: 'backend-api',
    explicitEndpoints: {
      authorizationEndpoint: 'https://security.example/auth',
      tokenEndpoint: 'https://security.example/token',
      jwksUri: 'https://security.example/jwks',
    },
    jwksOverride: jwks,
  }, store, () => nowSec * 1000);

  const removed = await oidc.handleBackchannelLogout(token);
  assert.equal(removed, 1);
  assert.equal(store.getSession(`__Host-booeluo_sid=${s1.id}`), null);
  assert.notEqual(store.getSession(`__Host-booeluo_sid=${s2.id}`), null);

  await assert.rejects(() => oidc.handleBackchannelLogout(token), /logout_token_replayed/);
});

test('AuthController initializes checking=true when configured and fires onSessionCleared on logout', async () => {
  let cleared = 0;
  const session = {
    ...unconfiguredAuthSession(),
    authConfigured: true,
    authenticated: true,
    securityState: 'ready' as const,
    user: { sub: 'u1', preferredUsername: 'alice', name: 'Alice', acr: 'aal1' },
    csrfToken: 'csrf-1',
  };
  const ctrl = new AuthController({
    readSession: async () => session,
    refresh: async () => session,
    logout: async () => ({ loggedOut: true, endSessionUrl: null }),
  }, true, () => { cleared++; });

  assert.equal(ctrl.getSnapshot().checking, true);
  await ctrl.check();
  assert.equal(ctrl.getSnapshot().authenticated, true);
  assert.equal(cleared, 0);

  await ctrl.logout();
  assert.equal(ctrl.getSnapshot().authenticated, false);
  assert.equal(cleared, 1);
  ctrl.dispose();
});

test('BFF core-policy and gateway-policy allow new search, graph, budget, and 96-char credential routes', () => {
  const sp = classifyCoreRoute('GET', '/core/v1/me/search-profile');
  assert.equal(sp.kind, 'allow');
  const lr = classifyCoreRoute('GET', '/core/v1/resources');
  assert.equal(lr.kind, 'allow');
  if (lr.kind === 'allow') {
    assert.equal(validateCoreQuery(lr.route, 'kind=profile&workflow_contract=search'), true);
    assert.equal(validateCoreQuery(lr.route, 'kind=profile&workflow_contract=invalid'), false);
  }
  const revs = classifyCoreRoute('GET', '/core/v1/resources/12/revisions');
  assert.equal(revs.kind, 'allow');
  if (revs.kind === 'allow') {
    assert.equal(validateCoreQuery(revs.route, 'order=desc'), true);
  }

  assert.equal(classifyGatewayRoute('POST', '/v1/core/search')?.operation, 'core-search');
  assert.equal(classifyGatewayRoute('POST', '/v1/core/graph')?.operation, 'core-graph');
  assert.equal(classifyGatewayRoute('GET', '/v1/admin/budgets')?.operation, 'budget-admin-read');
  assert.equal(classifyGatewayRoute('PUT', '/v1/admin/budgets/core-conn-42')?.operation, 'budget-admin-write');

  const longCred = 'a'.repeat(96);
  const credRoute = classifyGatewayRoute('POST', `/v1/credentials/${longCred}`);
  assert.equal(credRoute?.operation, 'cred-write');
  if (credRoute) {
    assert.equal(bodyPolicy(credRoute, { 'content-type': 'application/json', 'content-length': '20' }, 'unexpected=1').ok, false);
  }
});

test('route parser supports status/credentials tabs and sidebar preferences clamp properly', () => {
  const connStatus = parseRoute('/ai-providers/connections/42?tab=status');
  assert.equal(connStatus.page, 'ai-providers');
  if (connStatus.page === 'ai-providers' && connStatus.view === 'detail') assert.equal(connStatus.tab, 'status');

  const connCred = parseRoute('/ai-providers/connections/42?tab=credentials');
  if (connCred.page === 'ai-providers' && connCred.view === 'detail') assert.equal(connCred.tab, 'credentials');

  const modelCred = parseRoute('/ai-providers/models/42?tab=credentials');
  if (modelCred.page === 'ai-providers' && modelCred.view === 'detail') assert.equal(modelCred.tab, 'general');

  assert.equal(clampSidebarWidth(50), MIN_SIDEBAR_WIDTH);
  assert.equal(clampSidebarWidth(999), MAX_SIDEBAR_WIDTH);
  const mem = new Map<string, string>();
  const storage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
    removeItem: (k: string) => { mem.delete(k); },
  };
  assert.equal(readSidebarPrefs(storage).width, DEFAULT_SIDEBAR_WIDTH);
  writeSidebarPrefs({ width: 320, collapsed: true }, storage);
  assert.deepEqual(readSidebarPrefs(storage), { width: 320, collapsed: true });
  resetSidebarPrefs(storage);
  assert.deepEqual(readSidebarPrefs(storage), { width: DEFAULT_SIDEBAR_WIDTH, collapsed: false });
});
