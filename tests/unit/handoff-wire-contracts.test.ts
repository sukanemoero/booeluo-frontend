import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import {
  createLiveCoreRegistryAPI,
  mapCoreGraphResponse,
  mapCoreSearchResponse,
  mapOperatorBudgetDetail,
  mapOperatorBudgetSummary,
  serializeCoreGraphRequest,
  serializeCoreSearchRequest,
  serializeOperatorBudgetPutRequest,
} from '../../src/features/core-registry/index.ts';
import type { ManagedJsonClient, WritableJsonClient } from '../../src/infrastructure/http/client.ts';
import { createMultiServiceBff } from '../../scripts/bff/router.ts';
import { BffSessionStore } from '../../packages/auth/index.ts';

function loadFixture(name: string): unknown {
  return JSON.parse(readFileSync(join(process.cwd(), 'tests', 'fixtures', 'handoff', name), 'utf8'));
}

test('Handoff Search, Graph, and Budget wire fixtures match canonical TS adapters', async () => {
  // Search requests: 3 valid modes + 1 legacy invalid
  const storedReq = loadFixture('search-stored.request.json') as any;
  const textReq = loadFixture('search-text.request.json') as any;
  const imageReq = loadFixture('search-image.request.json') as any;
  assert.deepEqual(serializeCoreSearchRequest(storedReq), storedReq);
  assert.deepEqual(serializeCoreSearchRequest(textReq), textReq);
  assert.deepEqual(serializeCoreSearchRequest(imageReq), imageReq);
  assert.throws(() => serializeCoreSearchRequest(loadFixture('search-legacy.invalid.json') as any));

  // Search responses
  const textRes = mapCoreSearchResponse(loadFixture('search-text.response.json'), textReq);
  assert.equal(textRes.rerankApplied, true);
  assert.equal(textRes.rerankFallback, false);
  assert.deepEqual(textRes.hits.map(h => h.postId), [102, 101]);
  assert.equal(textRes.hits[0]?.rerankScore, 0.99);
  assert.equal('assetId' in textRes.hits[0]!, false);

  const storedRes = mapCoreSearchResponse(loadFixture('search-stored.response.json'), storedReq);
  assert.equal(storedRes.stages.queryEmbeddingStatus, 'not_used');
  assert.equal(storedRes.rerankApplied, false);
  assert.equal(storedRes.hits[0]?.rerankScore, null);

  // Graph request/response
  const graphReq = loadFixture('graph.request.json') as any;
  assert.deepEqual(serializeCoreGraphRequest(graphReq), graphReq);
  const graphRes = mapCoreGraphResponse(loadFixture('graph.response.json'), graphReq);
  assert.equal(graphRes.nodes.length, 2);
  assert.equal(graphRes.nodes[0]?.origin, true);
  assert.equal(graphRes.edges[0]?.targetPostId, 101);

  // Budget request/response/detail/list
  const budgetReq = loadFixture('budget-put.request.json') as any;
  assert.deepEqual(serializeOperatorBudgetPutRequest(budgetReq), budgetReq);
  assert.throws(() => serializeOperatorBudgetPutRequest(loadFixture('budget-legacy.invalid.json') as any));

  const summary = mapOperatorBudgetSummary(loadFixture('budget-summary.response.json'), 'core-conn-7');
  assert.equal(summary.capUsd, '0.50000000');
  assert.equal(summary.remainingUsd, '0.48000000');
  assert.equal(summary.maxLogicalAttempts, 2);

  const detail = mapOperatorBudgetDetail(loadFixture('budget-detail.response.json'), 'core-conn-7');
  assert.equal(detail.summary.account, 'core-conn-7');
  assert.deepEqual(detail.events, []);
  assert.deepEqual(detail.unresolved, []);

  // End-to-end through createLiveCoreRegistryAPI
  const posted: Array<{ path: string; body: unknown }> = [];
  const fakeHttp: WritableJsonClient & Pick<ManagedJsonClient, 'put'> = {
    async get(path) {
      if (path === '/v1/admin/budgets') return loadFixture('budget-list.response.json');
      if (path === '/v1/admin/budgets/core-conn-7') return loadFixture('budget-detail.response.json');
      throw new Error(`unexpected GET ${path}`);
    },
    async post(path, body) {
      posted.push({ path, body });
      if (path === '/v1/core/search') return loadFixture('search-text.response.json');
      if (path === '/v1/core/graph') return loadFixture('graph.response.json');
      throw new Error(`unexpected POST ${path}`);
    },
    async patch() { throw new Error('unused'); },
    async delete() { throw new Error('unused'); },
    async put(path, body) {
      posted.push({ path, body });
      if (path === '/v1/admin/budgets/core-conn-7') return loadFixture('budget-summary.response.json');
      throw new Error(`unexpected PUT ${path}`);
    },
  };
  const api = createLiveCoreRegistryAPI(fakeHttp);
  const liveSearch = await api.runCoreSearch!(textReq);
  assert.equal(liveSearch.hits[0]?.postId, 102);
  const liveGraph = await api.runCoreGraph!(graphReq);
  assert.equal(liveGraph.nodes[0]?.postId, 100);
  const liveBudgets = await api.listOperatorBudgets!();
  assert.equal(liveBudgets.length, 1);
  assert.equal(liveBudgets[0]?.account, 'core-conn-7');
  const livePut = await api.putOperatorBudget!('core-conn-7', budgetReq);
  assert.equal(livePut.capUsd, '0.50000000');
  assert.equal(posted.length, 3);
});

test('BFF injects server-side dual-audience tokens and enforces CSRF & scopes for /v1/core/search and /v1/core/graph', async () => {
  const seenHeaders: Array<{ path: string; auth: string | undefined; core: string | undefined }> = [];
  const backendSrv = createServer((req, res) => {
    seenHeaders.push({
      path: req.url ?? '',
      auth: req.headers.authorization,
      core: typeof req.headers['x-core-delegation-token'] === 'string' ? req.headers['x-core-delegation-token'] : undefined,
    });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.url === '/v1/core/search') {
      res.end(JSON.stringify(loadFixture('search-stored.response.json')));
    } else {
      res.end(JSON.stringify(loadFixture('graph.response.json')));
    }
  });
  await new Promise<void>(resolve => backendSrv.listen(0, '127.0.0.1', resolve));
  const backendPort = (backendSrv.address() as any).port;

  const store = new BffSessionStore({
    secureCookie: false,
    coreAudience: 'core-api',
    backendAudience: 'backend-api',
    idleTimeoutMs: 600_000,
    absoluteTimeoutMs: 3_600_000,
  });
  const created = store.createAuthenticatedSession({
    user: { sub: 'alice', preferredUsername: 'alice', name: 'alice', acr: 'aal1', authTime: null },
    coreToken: { token: 'server-core-tok', audience: 'core-api', scopes: ['core.registry.use', 'core.library.read'], expiresAtMs: Date.now() + 60_000, acr: 'aal1' },
    backendToken: { token: 'server-backend-tok', audience: 'backend-api', scopes: ['backend.jobs.read'], expiresAtMs: Date.now() + 60_000, acr: 'aal1' },
  });

  let bff: ReturnType<typeof createMultiServiceBff>;
  const bffSrv = createServer((req, res) => { if (!bff.handle(req, res)) { res.writeHead(404); res.end(); } });
  await new Promise<void>(resolve => bffSrv.listen(0, '127.0.0.1', resolve));
  const bffPort = (bffSrv.address() as any).port;
  const origin = `http://127.0.0.1:${bffPort}`;
  bff = createMultiServiceBff(
    {
      trustedProxyMode: 'loopback-proxy',
      publicOrigin: new URL(origin),
      core: null,
      backend: { url: new URL(`http://127.0.0.1:${backendPort}`), tls: {} },
      oidc: {
        issuer: 'https://sec.example',
        clientId: 'fe',
        clientSecret: 'sec',
        redirectUri: `${origin}/auth/callback`,
        coreAudience: 'core-api',
        backendAudience: 'backend-api',
        scopes: ['openid'],
        tls: {},
      } as any,
      sessionIdleTimeoutMs: 600_000,
      sessionAbsoluteTimeoutMs: 3_600_000,
      adminWritesEnabled: false,
    },
    { sessionStore: store, oidcClient: { probeSecurity: async () => 'ready' } as any },
  );

  try {
    const cookie = created.sessionCookieHeader.split(';')[0]!;
    const searchBody = JSON.stringify(loadFixture('search-stored.request.json'));
    const graphBody = JSON.stringify(loadFixture('graph.request.json'));

    // 1. Missing CSRF is rejected 403
    const noCsrf = await fetch(`${origin}/v1/core/search`, {
      method: 'POST',
      headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
      body: searchBody,
    });
    assert.equal(noCsrf.status, 403);

    // 2. Valid CSRF forwards server-side tokens and ignores browser-supplied tokens
    const okSearch = await fetch(`${origin}/v1/core/search`, {
      method: 'POST',
      headers: {
        Origin: origin,
        Cookie: cookie,
        'X-CSRF-Token': created.session.csrfToken,
        Authorization: 'Bearer attacker-token',
        'X-Core-Delegation-Token': 'attacker-core-token',
        'Content-Type': 'application/json',
      },
      body: searchBody,
    });
    assert.equal(okSearch.status, 200);

    const okGraph = await fetch(`${origin}/v1/core/graph`, {
      method: 'POST',
      headers: {
        Origin: origin,
        Cookie: cookie,
        'X-CSRF-Token': created.session.csrfToken,
        'Content-Type': 'application/json',
      },
      body: graphBody,
    });
    assert.equal(okGraph.status, 200);
    assert.equal(seenHeaders.length, 2);
    assert.equal(seenHeaders[0]?.auth, 'Bearer server-backend-tok');
    assert.equal(seenHeaders[0]?.core, 'server-core-tok');
    assert.equal(seenHeaders[1]?.auth, 'Bearer server-backend-tok');
    assert.equal(seenHeaders[1]?.core, 'server-core-tok');

    // 3. Session missing core.registry.use is denied 403 on /v1/core/graph
    const limited = store.createAuthenticatedSession({
      user: { sub: 'bob', preferredUsername: 'bob', name: 'bob', acr: 'aal1', authTime: null },
      coreToken: { token: 'bob-core', audience: 'core-api', scopes: ['core.library.read'], expiresAtMs: Date.now() + 60_000, acr: 'aal1' },
      backendToken: { token: 'bob-backend', audience: 'backend-api', scopes: ['backend.jobs.read'], expiresAtMs: Date.now() + 60_000, acr: 'aal1' },
    });
    const deniedGraph = await fetch(`${origin}/v1/core/graph`, {
      method: 'POST',
      headers: {
        Origin: origin,
        Cookie: limited.sessionCookieHeader.split(';')[0]!,
        'X-CSRF-Token': limited.session.csrfToken,
        'Content-Type': 'application/json',
      },
      body: graphBody,
    });
    assert.equal(deniedGraph.status, 403);
  } finally {
    bffSrv.close();
    backendSrv.close();
  }
});
