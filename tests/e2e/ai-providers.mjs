import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const distDir = path.resolve('dist');
const outDir = path.resolve('/tmp/antigravity/booeluo-ai-providers-ui-handoff/screenshots');
mkdirSync(outDir, { recursive: true });

if (!existsSync(path.join(distDir, 'index.html'))) {
  throw new Error('Missing dist/index.html. Run yarn build first.');
}

// Controlled synthetic in-memory BFF/Core/Broker mock server (NOT live Keycloak/OpenBao/Core).
let impactMode='legacy';
let nextResId = 10;
let nextRevId = 100;
const requestLog = [];
let faultMode = null; // null | 'upload-fail' | 'upload-timeout' | 'rename-conflict'

const resources = new Map([
  [1, { id: 1, kind: 'connection', name: 'OpenAI Main', generation: 2, active_revision_id: 11, archived_at: null, credential_ref: 'security:conn_1_synth' }],
  [2, { id: 2, kind: 'connection', name: 'OpenRouter Backup', generation: 1, active_revision_id: 12, archived_at: null, credential_ref: 'security:conn_2_synth' }],
  [3, { id: 3, kind: 'model', name: 'GPT-4o mini', generation: 1, active_revision_id: 21, archived_at: null, credential_ref: null }],
  [4, { id: 4, kind: 'model', name: 'Text Embedding 3 Small', generation: 1, active_revision_id: 22, archived_at: null, credential_ref: null }],
  [5, { id: 5, kind: 'profile', name: 'Default image analysis', generation: 1, active_revision_id: 31, archived_at: null, credential_ref: null }],
]);
const revisions = new Map([
  [11, { id: 11, resource_id: 1, kind: 'connection', created_at: '2026-12-26T01:42:00Z', settings: { protocol: 'https-json', provider: 'openai_compatible', dialect: 'openai_v1', auth: 'bearer', endpoint: 'https://api.example.com/v1', credential_ref: 'security:conn_1_synth', credential_version: 2, read_timeout_seconds: 30, rate_limit_rpm: 60, max_concurrency: 4, capabilities: ['chat', 'vision', 'embeddings'], enabled: true }, dependency_id: null, bindings: [] }],
  [12, { id: 12, resource_id: 2, kind: 'connection', created_at: '2026-12-25T22:18:00Z', settings: { protocol: 'https-json', provider: 'openrouter', dialect: 'openai_v1', auth: 'bearer', endpoint: 'https://openrouter.example.com/api/v1', credential_ref: 'security:conn_2_synth', credential_version: 1, enabled: true }, dependency_id: null, bindings: [] }],
  [21, { id: 21, resource_id: 3, kind: 'model', created_at: '2026-12-26T01:45:00Z', settings: { model_code: 'gpt-4o-mini', capabilities: ['vision', 'chat'], modalities: ['text', 'image'], context_window: 128000, max_output_tokens: 4096 }, dependency_id: 11, bindings: [] }],
  [22, { id: 22, resource_id: 4, kind: 'model', created_at: '2026-12-25T21:10:00Z', settings: { model_code: 'text-embedding-3-small', capabilities: ['embeddings'], modalities: ['text'], embedding_dimensions: 1536 }, dependency_id: 11, bindings: [] }],
  [31, { id: 31, resource_id: 5, kind: 'profile', created_at: '2026-12-26T01:51:00Z', settings: { schema_version: 1, workflow_contract: 'vision_analysis', workflow_version: 1 }, dependency_id: null, bindings: [
    { role: 'vision', model_revision_id: 21, priority: 1, required: true, overrides: { temperature: 0.2 } },
    { role: 'embedding', model_revision_id: 22, priority: 2, required: true },
  ] }],
]);
const credMeta = new Map([
  ['conn_1_synth', { credential_ref: 'security:conn_1_synth', current_version: 2, versions: [{ version: 1, created_time: '2026-12-25T10:00:00Z', destroyed: false, deleted: false }, { version: 2, created_time: '2026-12-26T01:40:00Z', destroyed: false, deleted: false }] }],
  ['conn_2_synth', { credential_ref: 'security:conn_2_synth', current_version: 1, versions: [{ version: 1, created_time: '2026-12-25T22:15:00Z', destroyed: false, deleted: false }] }],
]);
const grants = new Map([
  [1, [
    { id: 1, principal_type: 'group', principal_id: 10, principal_name: 'AI Researchers', permission: 'view' },
    { id: 2, principal_type: 'group', principal_id: 10, principal_name: 'AI Researchers', permission: 'use' },
    { id: 3, principal_type: 'user', principal_id: 2, principal_name: 'Alice', permission: 'view' },
  ]],
]);
const principals = [
  { type: 'user', id: 2, name: 'Alice' },
  { type: 'user', id: 3, name: 'Bob' },
  { type: 'group', id: 10, name: 'AI Researchers' },
  { type: 'group', id: 11, name: 'Reviewers' },
];

const mimeMap = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.png': 'image/png' };

function readBody(req) {
  return new Promise(resolve => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  const p = url.pathname;
  const m = req.method ?? 'GET';

  if (m !== 'GET' && m !== 'HEAD') {
    requestLog.push({ method: m, path: p });
  }

  if (p === '/runtime-config.json') {
    const base = JSON.parse(readFileSync(path.resolve('conf/frontend.json'), 'utf8'));
    return sendJson(res, 200, {
      ...base,
      app: { ...base.app, name: 'Booeluo', theme: 'dark', initialRoute: '/posts' },
      dataSource: { mode: 'live', bffAuth: true, coreConfigured: true },
    });
  }
  if (p === '/auth/session') {
    return sendJson(res, 200, {
      auth_configured: true,
      authenticated: true,
      security_state: 'ready',
      user: { sub: 'sub-eluo', name: 'Eluo', email: 'eluo@example.test' },
      csrf_token: 'synth-csrf-token',
      scopes: ['core.registry.read', 'core.registry.use', 'core.registry.write'],
      audiences: {
        core: { configured: true, available: true, expires_at: null, scopes: ['core.registry.read', 'core.registry.write'], reason: 'ok' },
        backend: { configured: true, available: true, expires_at: null, scopes: ['backend.credentials.write'], reason: 'ok' },
      },
      expires_at: null,
    });
  }
  if (p === '/v1/frontend/readiness') {
    return sendJson(res, 200, {
      observed_at: new Date().toISOString(),
      security: { state: 'online', reason: 'fixture', configured: true },
      core: { state: 'online', reason: 'fixture', configured: true, capabilities: { version: '1', authentication_configured: true, resource_registry: true, registry_snapshots: true, service_delegation: true, ingestion: true } },
      backend: { state: 'online', reason: 'fixture', configured: true, audience_configured: true },
    });
  }
  if (p === '/core/v1/capabilities') {
    return sendJson(res, 200, { version: '1', authentication_configured: true, resource_registry: true, registry_snapshots: true, service_delegation: true, ingestion: true, registry_bearer_writes: true, registry_acl_api: true, ...(impactMode==='legacy'?{}:{ux_features:{resource_impact_v1:true}}) });
  }
  if (p === '/core/v1/resources/1/impact' && m==='GET') {
    if(url.searchParams.get('action')!=='archive')return sendJson(res,400,{error:{code:'invalid_action'}});
    if(impactMode==='failed')return sendJson(res,503,{error:{code:'unavailable'}});
    const row=(n,kind,depth)=>({resource_id:n,revision_id:n+30,kind,name:'Demo '+n,depth});
    const affected=impactMode==='dependencies'?[row(3,'model',1),row(4,'model',1),row(5,'profile',2),row(5,'profile',2)]:[];
    return sendJson(res,200,{resource_id:1,generation:impactMode==='stale'?1:2,complete:impactMode!=='redacted',blocked:affected.length>0,affected});
  }
  if (p === '/core/v1/readiness') {
    return sendJson(res, 200, { registry: true, ingestion: true });
  }
  if (p === '/core/v1/principals') {
    const q = (url.searchParams.get('q') ?? '').toLowerCase();
    const items = principals.filter(x => !q || x.name.toLowerCase().includes(q));
    return sendJson(res, 200, { items });
  }
  if (p === '/core/v1/resources' && m === 'GET') {
    const kind = url.searchParams.get('kind');
    const state = url.searchParams.get('state');
    const q = (url.searchParams.get('q') ?? '').toLowerCase();
    let items = [...resources.values()];
    if (kind) items = items.filter(r => r.kind === kind);
    if (state === 'active') items = items.filter(r => r.active_revision_id !== null && !r.archived_at);
    else if (state === 'draft') items = items.filter(r => r.active_revision_id === null && !r.archived_at);
    else if (state === 'archived') items = items.filter(r => !!r.archived_at);
    else items = items.filter(r => !r.archived_at);
    if (q) items = items.filter(r => r.name.toLowerCase().includes(q));
    return sendJson(res, 200, { items, next: null });
  }
  if (p === '/core/v1/resources' && m === 'POST') {
    const body = JSON.parse(await readBody(req));
    const id = nextResId++;
    const revId = nextRevId++;
    const credRef = body.kind === 'connection' && body.settings?.protocol !== 'http-json' ? `security:conn_${id}_owned` : null;
    const resObj = { id, kind: body.kind, name: body.name, generation: 0, active_revision_id: null, archived_at: null, credential_ref: credRef };
    const settings = credRef ? { ...body.settings, credential_ref: credRef } : { ...body.settings };
    resources.set(id, resObj);
    revisions.set(revId, { id: revId, resource_id: id, kind: body.kind, created_at: new Date().toISOString(), settings, dependency_id: body.dependency_id ?? null, bindings: body.bindings ?? [] });
    return sendJson(res, 201, { ...resObj, draft_revision_id: revId });
  }

  let match;
  if ((match = p.match(/^\/core\/v1\/resources\/(\d+)$/))) {
    const id = Number(match[1]);
    const r = resources.get(id);
    if (!r) return sendJson(res, 404, { error: { code: 'not_found' } });
    if (m === 'GET') return sendJson(res, 200, r);
    if (m === 'PATCH') {
      const body = JSON.parse(await readBody(req));
      if (faultMode === 'rename-conflict') { faultMode = null; return sendJson(res, 409, { error: { code: 'conflict' } }); }
      if (body.generation !== r.generation) return sendJson(res, 409, { error: { code: 'conflict' } });
      r.name = body.name;
      r.generation += 1;
      return sendJson(res, 200, r);
    }
  }
  if ((match = p.match(/^\/core\/v1\/resources\/(\d+)\/revisions$/))) {
    const id = Number(match[1]);
    const r = resources.get(id);
    if (!r) return sendJson(res, 404, { error: { code: 'not_found' } });
    if (m === 'GET') {
      const items = [...revisions.values()].filter(v => v.resource_id === id).map(v => ({ id: v.id, resource_id: v.resource_id, kind: v.kind, created_at: v.created_at }));
      return sendJson(res, 200, { items, next: null });
    }
    if (m === 'POST') {
      const body = JSON.parse(await readBody(req));
      if (body.generation !== r.generation) return sendJson(res, 409, { error: { code: 'conflict' } });
      const revId = nextRevId++;
      revisions.set(revId, { id: revId, resource_id: id, kind: r.kind, created_at: new Date().toISOString(), settings: { ...body.settings }, dependency_id: body.dependency_id ?? null, bindings: body.bindings ?? [] });
      r.generation += 1;
      return sendJson(res, 201, { ...r, draft_revision_id: revId });
    }
  }
  if ((match = p.match(/^\/core\/v1\/resources\/(\d+)\/revisions\/(\d+)$/))) {
    const rev = revisions.get(Number(match[2]));
    if (!rev || rev.resource_id !== Number(match[1])) return sendJson(res, 404, { error: { code: 'not_found' } });
    return sendJson(res, 200, rev);
  }
  if ((match = p.match(/^\/core\/v1\/resources\/(\d+)\/activation$/)) && m === 'POST') {
    const r = resources.get(Number(match[1]));
    const body = JSON.parse(await readBody(req));
    if (!r || body.generation !== r.generation) return sendJson(res, 409, { error: { code: 'conflict' } });
    r.active_revision_id = body.revision_id;
    r.generation += 1;
    return sendJson(res, 200, r);
  }
  if ((match = p.match(/^\/core\/v1\/resources\/(\d+)\/archive$/)) && m === 'POST') {
    const r = resources.get(Number(match[1]));
    const body = JSON.parse(await readBody(req));
    if (!r || body.generation !== r.generation) return sendJson(res, 409, { error: { code: 'conflict' } });
    r.archived_at = new Date().toISOString();
    r.generation += 1;
    return sendJson(res, 200, r);
  }
  if ((match = p.match(/^\/core\/v1\/resources\/(\d+)\/permissions$/))) {
    const id = Number(match[1]);
    const r = resources.get(id);
    if (!r) return sendJson(res, 404, { error: { code: 'not_found' } });
    if (m === 'GET') {
      return sendJson(res, 200, { resource_id: id, owner_id: 1, owner_name: 'Eluo', generation: r.generation, items: grants.get(id) ?? [], next: null });
    }
    if (m === 'PATCH') {
      const body = JSON.parse(await readBody(req));
      if (body.generation !== r.generation) return sendJson(res, 409, { error: { code: 'conflict' } });
      const list = grants.get(id) ?? [];
      for (const op of body.ops) {
        if (op.action === 'grant') {
          const pType = op.user_id ? 'user' : 'group';
          const pId = op.user_id ?? op.group_id;
          const pObj = principals.find(x => x.type === pType && x.id === pId);
          list.push({ id: Math.floor(Math.random() * 100000) + 100, principal_type: pType, principal_id: pId, principal_name: pObj?.name ?? null, permission: op.permission });
        }
      }
      grants.set(id, list);
      r.generation += 1;
      return sendJson(res, 200, r);
    }
  }
  if ((match = p.match(/^\/core\/v1\/resources\/(\d+)\/effective-permissions$/))) {
    const id = Number(match[1]);
    return sendJson(res, 200, {
      resource_id: id,
      user_id: 1,
      active: true,
      is_owner: true,
      effective_permissions: ['view', 'use', 'edit', 'delete', 'share', 'manage'],
      provenance: { view: ['owner'], use: ['owner'], edit: ['owner'], delete: ['owner'], share: ['owner'], manage: ['owner'] },
      dependencies: id === 3 ? [{ resource_id: 1, revision_id: 11, kind: 'connection', name: 'OpenAI Main', archived: false, target_can_use: true, visible: true }] : [],
    });
  }
  if ((match = p.match(/^\/v1\/credentials\/([a-zA-Z0-9_-]+)\/metadata$/)) && m === 'GET') {
    const meta = credMeta.get(match[1]);
    if (!meta) return sendJson(res, 404, { error: { code: 'credential_not_found' } });
    return sendJson(res, 200, meta);
  }
  if ((match = p.match(/^\/v1\/credentials\/([a-zA-Z0-9_-]+)$/)) && m === 'POST') {
    const name = match[1];
    await readBody(req);
    if (faultMode === 'upload-fail') { faultMode = null; return sendJson(res, 422, { error: { code: 'invalid_ca_pem' } }); }
    const existing = credMeta.get(name);
    const nextVer = (existing?.current_version ?? 0) + 1;
    const versions = [...(existing?.versions ?? []), { version: nextVer, created_time: new Date().toISOString(), destroyed: false, deleted: false }];
    credMeta.set(name, { credential_ref: `security:${name}`, current_version: nextVer, versions });
    return sendJson(res, 201, { credential_ref: `security:${name}`, credential_version: nextVer, has_api_key: true, has_custom_ca: false, has_client_mtls: false });
  }

  // Static files + SPA fallback
  const filePath = path.join(distDir, p === '/' ? 'index.html' : p);
  if (existsSync(filePath) && !filePath.endsWith(path.sep) && path.extname(filePath)) {
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': mimeMap[ext] ?? 'application/octet-stream' });
    res.end(readFileSync(filePath));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(readFileSync(path.join(distDir, 'index.html')));
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const origin = `http://127.0.0.1:${port}`;

const browser = await chromium.launch({ headless: true, ...(process.env.BOOELUO_BROWSER_EXECUTABLE ? { executablePath: process.env.BOOELUO_BROWSER_EXECUTABLE } : {}) });
const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const page = await ctx.newPage();
  page.on('pageerror', e => { errors.push(e.message); console.error('PAGEERROR:', e.message); });
  page.on('console', m => { if (m.type() === 'error') console.error('CONSOLE:', m.text()); });

  // 1. Overview & typed Connections list
  await page.goto(`${origin}/ai-providers/connections`);
  await page.waitForTimeout(800);
  if (await page.locator('.fatal').count() > 0) {
    console.error('FATAL TEXT:', await page.locator('.fatal').innerText());
  }
  await page.getByText('OpenAI Main').waitFor({ timeout: 5000 });
  await page.screenshot({ path: path.join(outDir, '01-connections-list-1440.png'), fullPage: true });

  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({width, height: 900});
    assert.ok(await page.locator('.ai-tabs').evaluate(e => e.scrollWidth <= e.clientWidth + 1));
    const cell = page.locator('td[data-label="啟用版本"]').first();
    if (width < 730) {
      assert.equal(await cell.evaluate(e => getComputedStyle(e, '::before').content), '"啟用版本"');
    }
  }

  // The only allowed network effect of this sequence is the impact read.
  for(const scenario of ['legacy','dependencies','redacted','stale','failed','clear']){
    impactMode=scenario;
    const row=page.getByRole('row').filter({hasText:'OpenAI Main'});
    await row.getByRole('button',{name:'封存',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:/封存/});
    await dialog.locator('[aria-label="封存影響"][aria-busy="false"]').waitFor({timeout:5000});
    assert.equal(await dialog.getByRole('button',{name:'確認封存'}).isEnabled(),scenario==='clear');
    if(scenario==='dependencies'){
      assert.match(await dialog.innerText(),/影響 2 個模型、1 個 Profile/);
      assert.equal(await dialog.locator('li').count(),3);
      await page.screenshot({path:path.join(outDir,'dependency-preview.png'),animations:'disabled',fullPage:true});
    }
    if (scenario === 'dependencies') {
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'hidden'});
      assert.ok(await row.getByRole('button',{name:'封存',exact:true}).evaluate(e => document.activeElement === e));
    } else await dialog.getByRole('button',{name:'取消'}).click();
  }
  assert.equal(requestLog.length,0);
  impactMode='legacy';
  // 2. Click Add Connection -> opens /new with ZERO POST requests
  requestLog.length = 0;
  await page.getByRole('link', { name: '新增 Connection' }).click();
  await page.waitForURL('**/ai-providers/connections/new');
  await page.getByLabel(/顯示名稱/).waitFor();
  assert.equal(requestLog.length, 0, 'Opening /new must not send any mutation');
  const endpoint = page.locator('#ai-conn-endpoint');
  assert.equal(await endpoint.getAttribute('aria-invalid'), 'false');
  await endpoint.focus();
  await endpoint.blur();
  assert.equal(await endpoint.getAttribute('aria-invalid'), 'true');
  assert.equal(await page.locator('#ai-endpoint-hint').innerText(), '請填寫 Endpoint URL。');
  await page.fill('#ai-resource-name', 'Synthetic OpenAI');
  await page.fill('#ai-conn-endpoint', 'https://api.example.com/v1');
  await page.fill('#ai-cred-api-key', 'sk-synthetic-demo-only');
  await page.screenshot({ path: path.join(outDir, '02-new-connection-general-1440.png'), fullPage: true });

  // Tab changes must preserve the new resource and unsaved credentials.
  assert.equal(await endpoint.getAttribute('aria-invalid'), 'false');
  const generalTab = page.getByRole('tab',{name:'General',exact:true});
  const advancedTab = page.getByRole('tab',{name:'Advanced',exact:true});
  await generalTab.focus();
  for (const [key, expected] of [['End',advancedTab],['Home',generalTab],['ArrowLeft',advancedTab],
    ['ArrowRight',generalTab],['ArrowRight',advancedTab]]) {
    await page.keyboard.press(key);
    assert.ok(await expected.evaluate(e => e === document.activeElement));
    assert.equal(await generalTab.getAttribute('aria-selected'), 'true');
  }
  assert.equal(requestLog.length,0);
  await page.keyboard.press('Enter');
  await page.getByRole('tabpanel',{name:'Advanced',exact:true}).waitFor();
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.waitForFunction(() => document.getAnimations().length === 0);
  assert.equal(await advancedTab.evaluate(e => getComputedStyle(e,'::after').transitionDuration), '0s');
  await page.emulateMedia({reducedMotion:'no-preference'});
  const panel = page.locator('.ai-detail-grid');
  assert.ok(await panel.evaluate(e => {
    const root = document.documentElement;
    const style = getComputedStyle(root);
    const animated = [...document.querySelectorAll('.ai-panel-enter')].filter(el => getComputedStyle(el).animationName !== 'none');
    return root.dataset.motionTabs === 'false' ? animated.length === 0 :
      animated.length === 1 && animated[0] === e &&
      parseFloat(getComputedStyle(e).animationDuration) * 1000 === parseFloat(style.getPropertyValue('--motion-tabs-duration'));
  }));
  await page.fill('#ai-adv-read-timeout', '91');
  await page.getByRole('button', { name: 'JSON', exact: true }).click();
  assert.equal(await page.getByRole('tab', { name: 'Advanced', exact: true }).count(), 0);
  assert.equal(await page.locator('#ai-resource-name').inputValue(), 'Synthetic OpenAI');
  assert.equal(await page.locator('#ai-cred-api-key').inputValue(), 'sk-synthetic-demo-only');
  assert.equal(JSON.parse(await page.locator('#ai-raw-editor').inputValue()).read_timeout_seconds, 91);
  await page.fill('#ai-raw-editor', '{ incomplete');
  await page.getByRole('button', { name: 'YAML', exact: true }).click();
  assert.equal(await page.locator('#ai-raw-editor').inputValue(), '{ incomplete');
  const validDraft = { protocol: 'https-json', provider: 'openai_compatible', dialect: 'openai_v1', auth: 'bearer', endpoint: 'https://api.example.com/v1', enabled: true, read_timeout_seconds: 91 };
  await page.fill('#ai-raw-editor', JSON.stringify(validDraft, null, 2));
  await page.getByRole('button', { name: 'YAML', exact: true }).click();
  assert.match(await page.locator('#ai-raw-editor').inputValue(), /read_timeout_seconds: 91/);
  await page.getByRole('button', { name: 'Normal', exact: true }).click();
  assert.equal(await page.locator('#ai-adv-read-timeout').inputValue(), '91');
  await page.getByRole('tab', { name: 'General', exact: true }).click();
  assert.equal(await page.locator('#ai-resource-name').inputValue(), 'Synthetic OpenAI');
  assert.equal(await page.locator('#ai-conn-endpoint').inputValue(), validDraft.endpoint);
  assert.equal(await page.locator('#ai-cred-api-key').inputValue(), 'sk-synthetic-demo-only');
  assert.equal(requestLog.length, 0, 'Tab and code-mode changes must not send mutations');

  // 3. Expand TLS & mTLS disclosure
  await page.locator('.ai-tls-disclosure summary').click();
  await page.screenshot({ path: path.join(outDir, '03-new-connection-tls-expanded-1440.png'), fullPage: true });

  // 4. Switch to JSON mode -> Name & API Key / TLS stay visible; secret absent from code
  await page.getByRole('button', { name: 'JSON', exact: true }).click();
  await page.locator('#ai-raw-editor').waitFor();
  const rawVal = await page.locator('#ai-raw-editor').inputValue();
  assert.ok(!rawVal.includes('sk-synthetic-demo-only'), 'Secret must never appear in raw JSON');
  assert.ok(await page.locator('#ai-resource-name').isVisible(), 'Name must stay visible in JSON mode');
  assert.ok(await page.locator('#ai-cred-api-key').isVisible(), 'API Key must stay visible in JSON mode');
  await page.screenshot({ path: path.join(outDir, '04-new-connection-json-mode-1440.png'), fullPage: true });

  // 5. Switch back to Normal and trigger partial failure (upload-fail), verify recovery banner & no duplicate create
  await page.getByRole('button', { name: 'Normal', exact: true }).click();
  faultMode = 'upload-fail';
  await page.getByRole('button', { name: '建立草稿' }).click();
  await page.getByText(/部分完成/).waitFor();
  await page.screenshot({ path: path.join(outDir, '05-partial-save-recovery-1440.png'), fullPage: true });

  // Retry upload -> completes stage 2 & 3 with exactly 1 create POST
  await page.getByRole('button', { name: '重試上傳並完成' }).click();
  await page.waitForURL(/\/ai-providers\/connections\/\d+$/);
  const createPosts = requestLog.filter(r => r.method === 'POST' && r.path === '/core/v1/resources');
  assert.equal(createPosts.length, 1, 'Must never duplicate createResource on retry');
  // Ensure secret bytes are NOT in DOM or localStorage/sessionStorage (check Credentials tab for existing connections)
  await page.getByRole('tab', { name: 'Credentials', exact: true }).click();
  assert.equal(await page.locator('#ai-cred-api-key').inputValue(), '');
  await page.getByRole('tab', { name: 'General', exact: true }).click();
  const storageDump = await page.evaluate(() => JSON.stringify({ l: localStorage, s: sessionStorage }));
  assert.ok(!storageDump.includes('sk-synthetic-demo-only'));

  // Verify Status tab is present on existing Connection and sidebar resizer/collapse works
  assert.equal(await page.getByRole('tab', { name: '執行狀態', exact: true }).count(), 1);
  const resizer = page.getByRole('separator', { name: '調整側邊欄寬度' });
  await resizer.focus();
  await page.keyboard.press('ArrowRight');
  const collapseBtn = page.getByRole('button', { name: '收合側邊欄' });
  await collapseBtn.click();
  assert.equal(await page.locator('aside.sidebar').getAttribute('data-collapsed'), 'true');
  await page.getByRole('button', { name: '展開側邊欄' }).click();
  assert.equal(await page.locator('aside.sidebar').getAttribute('data-collapsed'), 'false');

  // 6. Rename existing resource -> PATCH only, zero POST /revisions
  requestLog.length = 0;
  await page.fill('#ai-resource-name', 'Synthetic OpenAI Renamed');
  await page.getByRole('button', { name: '儲存名稱' }).click();
  await page.getByText(/已更新名稱為/).waitFor();
  assert.equal(requestLog.filter(r => r.method === 'PATCH' && r.path.startsWith('/core/v1/resources/')).length, 1);
  assert.equal(requestLog.filter(r => r.method === 'POST' && r.path.endsWith('/revisions')).length, 0);

  // 7. List view shares identity-scoped counts across sidebar and all SectionTabs
  await page.goto(`${origin}/ai-providers/connections`);
  await page.locator('aside.sidebar [data-testid="nav-count-connections"]').waitFor();
  await page.locator('.ai-tabs').waitFor();
  assert.equal(await page.locator('.ai-tab-count').count(), 4, 'All 4 resource SectionTabs must retain shared counts on list view');

  // 8. Model detail
  await page.goto(`${origin}/ai-providers/models/3`);
  await page.getByLabel(/Connection/).waitFor();
  await page.screenshot({ path: path.join(outDir, '06-model-detail-1440.png'), fullPage: true });

  // 8. Profile detail with multiple bindings
  await page.goto(`${origin}/ai-providers/profiles/5`);
  await page.getByText('Binding 2').waitFor();
  await page.screenshot({ path: path.join(outDir, '07-profile-bindings-1440.png'), fullPage: true });

  // 9. Permissions tab + Share dialog
  await page.goto(`${origin}/ai-providers/connections/1?tab=permissions`);
  await page.getByText('AI Researchers').waitFor();
  await page.getByRole('button', { name: '分享資源' }).click();
  await page.locator('dialog[open]').waitFor();
  await page.screenshot({ path: path.join(outDir, '08-permissions-share-dialog-1440.png'), fullPage: true });
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('dialog[open]').count(), 0);

  // 10. Revisions tab
  await page.goto(`${origin}/ai-providers/connections/1?tab=revisions`);
  await page.getByText('Revision #11').waitFor();
  await page.screenshot({ path: path.join(outDir, '09-revisions-1440.png'), fullPage: true });

  // 11. Responsive overflow checks + Mobile 390px screenshot
  for (const w of [1440, 1024, 768, 320, 390]) {
    await page.setViewportSize({ width: w, height: 844 });
    await page.goto(`${origin}/ai-providers/connections/new`);
    await page.locator('#ai-resource-name').waitFor();
    const ok = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    assert.ok(ok, `Overflow detected at ${w}px`);
  }
  await page.screenshot({ path: path.join(outDir, '10-mobile-new-connection-390.png'), fullPage: true });

  assert.deepEqual(errors, [], `Page errors: ${errors.join('; ')}`);
  console.log(JSON.stringify({ passed: true, screenshots: outDir, requestLogCount: requestLog.length }, null, 2));
} finally {
  await browser.close();
  server.close();
}
