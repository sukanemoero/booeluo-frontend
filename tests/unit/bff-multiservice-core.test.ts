import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createMultiServiceBff } from '../../scripts/bff/router.ts';
import { createLiveCoreRegistryAPI } from '../../src/features/core-registry/live.ts';
import { AuthController, createLiveAuthSessionAPI } from '../../src/features/auth/index.ts';
import { createLiveSystemAPI } from '../../src/features/system/live.ts';
import { StatusController } from '../../src/features/system/status.ts';
import { createHttpClient } from '../../src/infrastructure/http/client.ts';
import { AppError } from '../../src/core/errors.ts';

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

test('Backend outage preserves Core Registry reads and surfaces independent degraded readiness', async () => {
  let coreWritesReceived = 0;
  const coreServer = http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') { coreWritesReceived++; res.writeHead(500); res.end(); return; }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.url === '/core/v1/readiness') { res.end(JSON.stringify({ status: 'ok' })); return; }
    if (req.url === '/core/v1/capabilities') {
      res.end(JSON.stringify({ version: '1', authentication_configured: true, resource_registry: true, registry_snapshots: true, service_delegation: false, ingestion: false }));
      return;
    }
    if (req.url === '/core/v1/resources?kind=model') {
      res.end(JSON.stringify({ items: [{ id: 7, kind: 'model', name: 'vision-a', state: 'active', generation: 2, active_revision_id: 9 }], next: null }));
      return;
    }
    if (req.url === '/core/v1/resources/7/resolution') {
      res.end(JSON.stringify({ resource_id: 7, revision_id: 9, kind: 'model' }));
      return;
    }
    res.writeHead(404); res.end(JSON.stringify({ error: { code: 'not_found' } }));
  });
  const corePort = await listen(coreServer);

  // Pick a closed loopback port to simulate Backend outage deterministically.
  const deadProbe = http.createServer();
  const deadBackendPort = await listen(deadProbe);
  await closeServer(deadProbe);

  let bff!: ReturnType<typeof createMultiServiceBff>;
  const bffServer = http.createServer((req, res) => {
    if (!bff.handle(req, res)) { res.writeHead(404); res.end(); }
  });
  const bffPort = await listen(bffServer);
  const origin = `http://127.0.0.1:${bffPort}`;

  bff = createMultiServiceBff({
    publicOrigin: new URL(origin),
    trustedProxyMode: 'loopback-proxy',
    core: { url: new URL(`http://127.0.0.1:${corePort}`), tls: {} },
    backend: { url: new URL(`http://127.0.0.1:${deadBackendPort}`), tls: {} },
    oidc: {
      issuer: 'https://auth.example.internal/realms/booeluo',
      clientId: 'frontend-gateway',
      redirectUri: `${origin}/auth/callback`,
      scopes: ['openid', 'core.registry.read'],
      coreAudience: 'core-api',
      backendAudience: 'backend-api',
    },
    sessionIdleTimeoutMs: 900_000,
    sessionAbsoluteTimeoutMs: 7_200_000,
    adminWritesEnabled: false,
  });

  try {
    // Seed a read-only session (core.registry.read ONLY, without core.registry.use).
    const readOnly = bff.store!.createAuthenticatedSession({
      user: { sub: 'u-read', preferredUsername: 'reader', name: 'Reader', acr: 'aal1', authTime: null },
      coreToken: { token: 'core-read-token', audience: 'core-api', scopes: ['core.registry.read'], expiresAtMs: Date.now() + 60_000, acr: 'aal1' },
    });
    const readCookie = `booeluo_sid=${readOnly.session.id}`;

    // Independent readiness shows Core online while Backend is offline.
    const readinessRes = await rawRequest(bffPort, '/v1/frontend/readiness');
    assert.equal(readinessRes.status, 200);
    const readiness = JSON.parse(readinessRes.body);
    assert.equal(readiness.core.state, 'online');
    assert.equal(readiness.core.capabilities.resource_registry, true);
    assert.equal(readiness.backend.state, 'offline');

    // Core Registry read succeeds even while Backend is completely down!
    const listRes = await rawRequest(bffPort, '/core/v1/resources?kind=model', { headers: { Cookie: readCookie } });
    assert.equal(listRes.status, 200);
    assert.equal(JSON.parse(listRes.body).items[0].name, 'vision-a');

    // Scope enforcement: core.registry.use endpoint rejects token lacking core.registry.use.
    const noScope = await rawRequest(bffPort, '/core/v1/resources/7/resolution', { headers: { Cookie: readCookie } });
    assert.equal(noScope.status, 403);
    assert.ok(noScope.body.includes('insufficient_scope'));

    // Scope enforcement: core.registry.write endpoint rejects token lacking core.registry.write (and never forwards to Core).
    const writeRes = await rawRequest(bffPort, '/core/v1/resources', {
      method: 'POST',
      headers: { Cookie: readCookie, Origin: origin, 'X-CSRF-Token': readOnly.session.csrfToken, 'Content-Type': 'application/json', 'Content-Length': '2' },
      body: '{}',
    });
    assert.equal(writeRes.status, 403);
    assert.ok(writeRes.body.includes('insufficient_scope'));
    assert.equal(coreWritesReceived, 0);

    // Backend workload execution-snapshot endpoint is NEVER exposed by Frontend BFF.
    const execSnap = await rawRequest(bffPort, '/core/v1/execution-snapshot', {
      method: 'POST',
      headers: { Cookie: readCookie, Origin: origin },
    });
    assert.equal(execSnap.status, 404);

    // Frontend StatusController stays degraded (NOT collapsed to offline) when Core is online and Backend is down.
    const statusCtrl = new StatusController(createLiveSystemAPI({
      async get(path) {
        if (path === '/v1/frontend/readiness') return readiness;
        throw new AppError('offline', 'Backend down');
      },
    }, 1000), 1500, 'live');
    try {
      await statusCtrl.check();
      const snap = statusCtrl.getSnapshot();
      assert.equal(snap.state, 'degraded');
      assert.equal(snap.services.find(s => s.id === 'core')?.state, 'online');
      assert.equal(snap.services.find(s => s.id === 'backend')?.state, 'offline');
      assert.equal(snap.services.find(s => s.id === 'processing')?.state, 'offline');
    } finally {
      statusCtrl.dispose();
    }
  } finally {
    await Promise.all([closeServer(bffServer), closeServer(coreServer)]);
  }
});

test('HttpClient attaches same-origin credentials and CSRF header on mutations, and AuthController clears drafts on logout', async () => {
  const seen: Array<{ url: string; method: string; credentials: RequestCredentials | undefined; csrf: string | null }> = [];
  let csrf = 'csrf-secret-token-123';
  const stubFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    seen.push({ url, method: init?.method ?? 'GET', credentials: init?.credentials, csrf: headers.get('X-CSRF-Token') });
    if (url === '/auth/session') {
      return new Response(JSON.stringify({
        auth_configured: true, authenticated: true, security_state: 'ready',
        user: { sub: 'u1', preferred_username: 'alice', name: 'Alice', acr: 'aal1' },
        csrf_token: csrf, scopes: ['core.registry.read'],
        audiences: {
          core: { configured: true, available: true, expires_at: null, scopes: ['core.registry.read'] },
          backend: { configured: false, available: false, expires_at: null, scopes: [], reason: 'backend_audience_contract_pending' },
        },
        expires_at: null,
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url === '/auth/logout') {
      return new Response(JSON.stringify({ logged_out: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url === '/core/v1/capabilities') {
      return new Response(JSON.stringify({ version: '1', authentication_configured: true, resource_registry: true, registry_snapshots: false, service_delegation: false, ingestion: false }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({ error: { code: 'not_found' } }), { status: 404, headers: { 'Content-Type': 'application/json' } });
  };

  let clearedCount = 0;
  let controller!: AuthController;
  const httpClient = createHttpClient(stubFetch, { credentials: 'same-origin', getCsrfToken: () => controller.getCsrfToken() });
  controller = new AuthController(createLiveAuthSessionAPI(httpClient), true, () => { clearedCount++; });
  try {
    await controller.check();
    assert.equal(controller.getSnapshot().authenticated, true);
    assert.equal(controller.getCsrfToken(), csrf);

    const coreApi = createLiveCoreRegistryAPI(httpClient);
    const caps = await coreApi.getCapabilities();
    assert.equal(caps.resourceRegistry, true);
    assert.equal(caps.registrySnapshots, false);

    const logout = await controller.logout();
    assert.equal(logout.loggedOut, true);
    assert.equal(controller.getSnapshot().authenticated, false);
    assert.equal(controller.getCsrfToken(), null);
    assert.equal(clearedCount, 1);

    assert.equal(seen[0]?.credentials, 'same-origin');
    assert.equal(seen[0]?.csrf, null, 'GET requests do not attach CSRF header');
    assert.equal(seen[2]?.method, 'POST');
    assert.equal(seen[2]?.csrf, csrf, 'POST mutations attach CSRF header');
  } finally {
    controller.dispose();
  }
});


test('Profile apply requires both session audiences and CSRF, never browser-supplied tokens',async()=>{
  let received=0;
  const backend=http.createServer((req,res)=>{
    received++;
    assert.equal(req.headers.authorization,'Bearer backend-fixture');
    assert.equal(req.headers['x-core-delegation-token'],'core-fixture');
    assert.equal(req.headers['idempotency-key'],'apply-fixture');
    req.resume();
    res.writeHead(202,{'Content-Type':'application/json'});res.end('{}');
  });
  const backendPort=await listen(backend);
  let bff!:ReturnType<typeof createMultiServiceBff>;
  const server=http.createServer((req,res)=>{if(!bff.handle(req,res)){res.writeHead(404);res.end();}});
  const port=await listen(server),origin='http://127.0.0.1:'+port;
  bff=createMultiServiceBff({
    publicOrigin:new URL(origin),trustedProxyMode:'loopback-proxy',
    core:{url:new URL('http://127.0.0.1:'+backendPort),tls:{}},
    backend:{url:new URL('http://127.0.0.1:'+backendPort),tls:{}},
    oidc:{issuer:'https://auth.example.internal/realms/booeluo',clientId:'frontend-gateway',redirectUri:origin+'/auth/callback',scopes:['openid','core.registry.use'],coreAudience:'core-api',backendAudience:'backend-api'},
    sessionIdleTimeoutMs:900000,sessionAbsoluteTimeoutMs:7200000,adminWritesEnabled:false,
  });
  try{
    const user={sub:'u1',preferredUsername:'fixture',name:'Fixture',acr:'aal2',authTime:null};
    const coreToken={token:'core-fixture',audience:'core-api',scopes:['core.registry.use'],expiresAtMs:Date.now()+60000,acr:'aal2'};
    const backendToken={token:'backend-fixture',audience:'backend-api',scopes:['backend.jobs.write'],expiresAtMs:Date.now()+60000,acr:'aal2'};
    const both=bff.store!.createAuthenticatedSession({user,coreToken,backendToken}).session;
    const noCore=bff.store!.createAuthenticatedSession({user,coreToken:null,backendToken}).session;
    const noBackend=bff.store!.createAuthenticatedSession({user,coreToken}).session;
    const noUse=bff.store!.createAuthenticatedSession({user,coreToken:{...coreToken,scopes:['core.registry.read']},backendToken}).session;
    const body=JSON.stringify({capability:'vision',expected_asset_revision:1,expected_generation:1,core_resource_id:7,core_revision_id:9});
    const path='/v1/assets/11111111-1111-4111-8111-111111111111/profile-apply';
    const post=(session:typeof both,csrf=true)=>rawRequest(port,path,{method:'POST',body,headers:{
      Cookie:'booeluo_sid='+session.id,Origin:origin,...(csrf?{'X-CSRF-Token':session.csrfToken}:{}),
      'Content-Type':'application/json','Content-Length':String(Buffer.byteLength(body)),'Idempotency-Key':'apply-fixture',
      Authorization:'Bearer attacker-supplied','X-Core-Delegation-Token':'attacker-supplied',
    }});
    assert.equal((await post(both,false)).status,403);
    assert.equal((await post(noCore)).status,401);
    assert.equal((await post(noBackend)).status,401);
    assert.equal((await post(noUse)).status,403);
    assert.equal(received,0);
    assert.equal((await post(both)).status,202);
    assert.equal(received,1);
  }finally{await Promise.all([closeServer(server),closeServer(backend)]);}
});


test('Native media link BFF uses only session tokens with library read and jobs scopes',async()=>{
  let hits=0;
  const backend=http.createServer((req,res)=>{
    hits++;
    assert.equal(req.url,'/v1/core/posts/7/asset-link');
    assert.equal(req.headers.authorization,'Bearer backend-fixture');
    assert.equal(req.headers['x-core-delegation-token'],'core-fixture');
    req.resume();res.writeHead(200,{'Content-Type':'application/json'});res.end('{}');
  });
  const backendPort=await listen(backend);
  let bff!:ReturnType<typeof createMultiServiceBff>;
  const server=http.createServer((req,res)=>{if(!bff.handle(req,res)){res.writeHead(404);res.end();}});
  const port=await listen(server),origin='http://127.0.0.1:'+port;
  bff=createMultiServiceBff({
    publicOrigin:new URL(origin),trustedProxyMode:'loopback-proxy',
    core:{url:new URL('http://127.0.0.1:'+backendPort),tls:{}},
    backend:{url:new URL('http://127.0.0.1:'+backendPort),tls:{}},
    oidc:{issuer:'https://auth.example.internal/realms/booeluo',clientId:'frontend-gateway',redirectUri:origin+'/auth/callback',scopes:['openid','core.library.read'],coreAudience:'core-api',backendAudience:'backend-api'},
    sessionIdleTimeoutMs:900000,sessionAbsoluteTimeoutMs:7200000,adminWritesEnabled:false,
  });
  try{
    const user={sub:'u1',preferredUsername:'fixture',name:'Fixture',acr:'aal2',authTime:null};
    const coreToken={token:'core-fixture',audience:'core-api',scopes:['core.library.read'],expiresAtMs:Date.now()+60000,acr:'aal2'};
    const backendToken={token:'backend-fixture',audience:'backend-api',scopes:['backend.jobs.read'],expiresAtMs:Date.now()+60000,acr:'aal2'};
    const reader=bff.store!.createAuthenticatedSession({user,coreToken,backendToken}).session;
    const writer=bff.store!.createAuthenticatedSession({user,coreToken,backendToken:{...backendToken,scopes:['backend.jobs.write']}}).session;
    const noCore=bff.store!.createAuthenticatedSession({user,coreToken:null,backendToken}).session;
    const wrongScope=bff.store!.createAuthenticatedSession({user,coreToken:{...coreToken,scopes:['core.registry.use']},backendToken}).session;
    const request=(session:typeof reader,method:string,csrf=true)=>rawRequest(port,'/v1/core/posts/7/asset-link',{method,headers:{
      Cookie:'booeluo_sid='+session.id,Origin:origin,...(csrf?{'X-CSRF-Token':session.csrfToken}:{}),
      Authorization:'Bearer attacker','X-Core-Delegation-Token':'attacker',
    }});
    assert.equal((await request(reader,'POST')).status,403);
    assert.equal((await request(writer,'POST',false)).status,403);
    assert.equal((await request(noCore,'GET')).status,401);
    assert.equal((await request(wrongScope,'GET')).status,403);
    assert.equal(hits,0);
    assert.equal((await request(reader,'GET')).status,200);
    assert.equal((await request(writer,'POST')).status,200);
    assert.equal(hits,2);
  }finally{await Promise.all([closeServer(server),closeServer(backend)]);}
});


test('Native similarity is a read-only scoped search, but still requires CSRF and both Core scopes',async()=>{
  let hits=0;
  const backend=http.createServer((req,res)=>{
    hits++;
    assert.equal(req.url,'/v1/core/posts/7/similar');
    assert.equal(req.headers.authorization,'Bearer backend-fixture');
    assert.equal(req.headers['x-core-delegation-token'],'core-fixture');
    assert.equal(req.headers['idempotency-key'],undefined);
    req.resume();res.writeHead(200,{'Content-Type':'application/json'});res.end('{}');
  });
  const backendPort=await listen(backend);
  let bff!:ReturnType<typeof createMultiServiceBff>;
  const server=http.createServer((req,res)=>{if(!bff.handle(req,res)){res.writeHead(404);res.end();}});
  const port=await listen(server),origin='http://127.0.0.1:'+port;
  bff=createMultiServiceBff({
    publicOrigin:new URL(origin),trustedProxyMode:'loopback-proxy',
    core:{url:new URL('http://127.0.0.1:'+backendPort),tls:{}},
    backend:{url:new URL('http://127.0.0.1:'+backendPort),tls:{}},
    oidc:{issuer:'https://auth.example.internal/realms/booeluo',clientId:'frontend-gateway',redirectUri:origin+'/auth/callback',scopes:['openid','core.library.read','core.registry.use'],coreAudience:'core-api',backendAudience:'backend-api'},
    sessionIdleTimeoutMs:900000,sessionAbsoluteTimeoutMs:7200000,adminWritesEnabled:false,
  });
  try{
    const user={sub:'u1',preferredUsername:'fixture',name:'Fixture',acr:'aal2',authTime:null};
    const coreToken={token:'core-fixture',audience:'core-api',scopes:['core.library.read','core.registry.use'],expiresAtMs:Date.now()+60000,acr:'aal2'};
    const backendToken={token:'backend-fixture',audience:'backend-api',scopes:['backend.jobs.read'],expiresAtMs:Date.now()+60000,acr:'aal2'};
    const reader=bff.store!.createAuthenticatedSession({user,coreToken,backendToken}).session;
    const noLibrary=bff.store!.createAuthenticatedSession({user,coreToken:{...coreToken,scopes:['core.registry.use']},backendToken}).session;
    const noUse=bff.store!.createAuthenticatedSession({user,coreToken:{...coreToken,scopes:['core.library.read']},backendToken}).session;
    const noBackend=bff.store!.createAuthenticatedSession({user,coreToken}).session;
    const body=JSON.stringify({core_resource_id:12,core_revision_id:45,role:'semantic',top_k:20});
    const request=(session:typeof reader,csrf=true)=>rawRequest(port,'/v1/core/posts/7/similar',{method:'POST',body,headers:{
      Cookie:'booeluo_sid='+session.id,Origin:origin,...(csrf?{'X-CSRF-Token':session.csrfToken}:{}),
      'Content-Type':'application/json','Content-Length':String(Buffer.byteLength(body)),
      Authorization:'Bearer attacker','X-Core-Delegation-Token':'attacker',
    }});
    assert.equal((await request(reader,false)).status,403);
    assert.equal((await request(noLibrary)).status,403);
    assert.equal((await request(noUse)).status,403);
    assert.equal((await request(noBackend)).status,401);
    assert.equal(hits,0);
    assert.equal((await request(reader)).status,200);
    assert.equal(hits,1);
  }finally{await Promise.all([closeServer(server),closeServer(backend)]);}
});


test('Credential BFF refreshes missing Core audience before forwarding exactly once', async () => {
  let hits = 0;
  const backend = http.createServer((req, res) => {
    hits++;
    assert.equal(req.headers.authorization, 'Bearer backend-fixture');
    assert.equal(req.headers['x-core-bearer-token'], 'core-refreshed');
    assert.equal(req.headers['x-core-resource-id'], '7');
    req.resume();
    res.writeHead(201, {'Content-Type':'application/json'});
    res.end('{}');
  });
  const backendPort = await listen(backend);
  let bff!: ReturnType<typeof createMultiServiceBff>;
  const server = http.createServer((req,res) => { if (!bff.handle(req,res)) { res.writeHead(404); res.end(); } });
  const port = await listen(server), origin = 'http://127.0.0.1:'+port;
  bff = createMultiServiceBff({
    publicOrigin:new URL(origin), trustedProxyMode:'loopback-proxy',
    core:{url:new URL('http://127.0.0.1:'+backendPort),tls:{}},
    backend:{url:new URL('http://127.0.0.1:'+backendPort),tls:{}},
    oidc:{issuer:'https://auth.example.internal/realms/booeluo',clientId:'frontend-gateway',redirectUri:origin+'/auth/callback',scopes:['openid','core.registry.edit'],coreAudience:'core-api',backendAudience:'backend-api'},
    sessionIdleTimeoutMs:900000,sessionAbsoluteTimeoutMs:7200000,adminWritesEnabled:false,
  });
  try {
    const user={sub:'u1',preferredUsername:'fixture',name:'Fixture',acr:'aal2',authTime:null};
    const backendToken={token:'backend-fixture',audience:'backend-api',scopes:['backend.jobs.write'],expiresAtMs:Date.now()+60000,acr:'aal2'};
    const coreToken={token:'core-refreshed',audience:'core-api',scopes:['core.registry.edit'],expiresAtMs:Date.now()+60000,acr:'aal2'};
    const missing=bff.store!.createAuthenticatedSession({user,coreToken:null,backendToken}).session;
    const refreshable=bff.store!.createAuthenticatedSession({user,coreToken:null,backendToken,coreRefreshToken:'fixture-refresh'}).session;
    let refreshes=0;
    bff.oidc!.refreshCoreToken=async session=>{refreshes++; return {...session,coreToken};};
    const body=JSON.stringify({api_key:'synthetic'});
    const post=(session:typeof missing,csrf=true,resourceId='7')=>rawRequest(port,'/v1/credentials/conn_fixture',{
      method:'POST',body,headers:{Cookie:'booeluo_sid='+session.id,Origin:origin,...(csrf?{'X-CSRF-Token':session.csrfToken}:{}),
        'Content-Type':'application/json','Content-Length':String(Buffer.byteLength(body)),
        'X-Core-Resource-Id':resourceId,'X-Core-Bearer-Token':'attacker','Authorization':'Bearer attacker'},
    });
    assert.equal((await post(refreshable,false)).status,403);
    assert.equal((await post(missing)).status,401);
    assert.equal(hits,0);
    assert.equal(refreshes,0);
    assert.equal((await post(refreshable)).status,201);
    assert.equal(hits,1);
    assert.equal(refreshes,1);
    assert.equal((await post(refreshable,true,'bad')).status,400);
    assert.equal(hits,1);
  } finally {await Promise.all([closeServer(server),closeServer(backend)]);}
});

test('Credential diagnostics keep only bounded machine codes', async () => {
  const {responseError}=await import('../../src/infrastructure/http/client.ts');
  assert.match(responseError(403,{error:{code:'credential_policy_denied'}}).message,/credential_policy_denied/);
  assert.match(responseError(403,{error:'resource_permission_denied'}).message,/resource_permission_denied/);
  assert.doesNotMatch(responseError(502,{error:{code:'credential_write_failed',message:'secret-fixture'}}).message,/secret-fixture/);
});
