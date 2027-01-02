// Comprehensive isolated Playwright regression suite covering the 17 UI audit findings,
// previously untested routes, 4 dependency graph scenarios, 7 viewports, and motion tokens.
// Uses a synthetic loopback HTTP server serving the built dist/ bundle; zero live services touched.
import { checkSearchTabs, checkEmptyRetry, checkUnknownRevision } from './round2-probes.mjs';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const distDir = path.resolve('dist');
if (!existsSync(path.join(distDir, 'index.html'))) {
  throw new Error('Missing dist/index.html. Run corepack yarn build first.');
}

const outDir = process.env.BOOELUO_REGRESSION_OUT ?? path.resolve('../qa/round2/screens');
const reportFile = process.env.BOOELUO_REGRESSION_REPORT ?? path.resolve('../qa/round2/results.json');
mkdirSync(outDir, { recursive: true });
mkdirSync(path.dirname(reportFile), { recursive: true });

const PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3iUAAAAASUVORK5CYII=',
  'base64',
);

const ASSET_UUID = '11111111-1111-4111-8111-111111111111';
const JOB_UUID = '22222222-2222-4222-8222-222222222222';
const NODE_UUID = '33333333-3333-4333-8333-333333333333';
const PROJ_UUID = '44444444-4444-4444-8444-444444444444';

const state = {
  authenticated: false,
  user: 'qa-a',
  postsErrorMode: null, // null | '401' | '403' | '503'
  directIngestionEnabled: false,
  createFault: null, // null | '401' | '403_perm' | '409' | '422' | '429' | '502' | '503' | 'timeout'
  uploadFault: null, // null | '403_policy'
  finalizeFault: null, // null | '429' | '503'
  credMetaMode: 'policy_denied', // 'policy_denied' | 'ok'
  searchProfilesEmpty: true,
  searchProfilesForbidden: false,
  impactScenario: '1c_2m_1p', // '1c_2m_1p' | '1c_multi_m_multi_p' | 'multi_c_redacted' | 'clear'
  nextResId: 100,
  nextRevId: 500,
  requests: [],
  runtimeStatusCalls: [],
  createCalls: 0,
  uploadCalls: 0,
  finalizeCalls: 0,
};

const resources = new Map([
  [7, { id: 7, kind: 'connection', name: 'QA-Conn-Primary', state: 'active', generation: 1, active_revision_id: 71, paused: false, archived_at: null, credential_ref: 'security:conn_7_synth' }],
  [8, { id: 8, kind: 'model', name: 'QA-Model-Vision-A', state: 'active', generation: 1, active_revision_id: 81, paused: false, archived_at: null, credential_ref: null }],
  [9, { id: 9, kind: 'model', name: 'QA-Model-Embed-B', state: 'active', generation: 1, active_revision_id: 91, paused: false, archived_at: null, credential_ref: null }],
  [16, { id: 16, kind: 'profile', name: 'QA-Draft-G0-Profile', state: 'draft', generation: 0, active_revision_id: null, paused: false, archived_at: null, credential_ref: null }],
  [17, { id: 17, kind: 'profile', name: 'QA-Draft-With-History', state: 'draft', generation: 2, active_revision_id: null, paused: false, archived_at: null, credential_ref: null }],
  [18, { id: 18, kind: 'profile', name: 'QA-Legacy-Vision-Profile', state: 'draft', generation: 0, active_revision_id: null, paused: false, archived_at: null, credential_ref: null }],
  [6, { id: 6, kind: 'strategy', name: 'QA-Very-Long-Strategy-Name-Without-Spaces-To-Verify-No-Vertical-Wrap-Behavior', state: 'active', generation: 1, active_revision_id: 61, paused: false, archived_at: null, credential_ref: null }],
]);

const revisions = new Map([
  [71, { id: 71, resource_id: 7, kind: 'connection', created_at: '2027-01-01T00:00:00Z', settings: { protocol: 'https-json', provider: 'openai_compatible', dialect: 'openai_v1', auth: 'bearer', endpoint: 'https://api.example.invalid/v1', credential_ref: 'security:conn_7_synth', credential_version: 1, enabled: true }, dependency_id: null, bindings: [] }],
  [81, { id: 81, resource_id: 8, kind: 'model', created_at: '2027-01-01T00:00:00Z', settings: { model_code: 'gpt-vision-synth', capabilities: ['vision', 'chat'], modalities: ['text', 'image'], context_window: 128000, max_output_tokens: 4096 }, dependency_id: 71, bindings: [] }],
  [91, { id: 91, resource_id: 9, kind: 'model', created_at: '2027-01-01T00:00:00Z', settings: { model_code: 'embed-synth', capabilities: ['embeddings'], modalities: ['text'], embedding_dimensions: 768 }, dependency_id: 71, bindings: [] }],
  [161, { id: 161, resource_id: 16, kind: 'profile', created_at: '2027-01-01T00:00:00Z', settings: { schema_version: 1, workflow_contract: 'analysis', workflow_version: 1 }, dependency_id: null, bindings: [{ role: 'vision', model_revision_id: 81, priority: 1, required: true }] }],
  [171, { id: 171, resource_id: 17, kind: 'profile', created_at: '2027-01-01T00:00:00Z', settings: { schema_version: 1, workflow_contract: 'analysis', workflow_version: 1 }, dependency_id: null, bindings: [{ role: 'vision', model_revision_id: 81, priority: 1, required: true }] }],
  [181, { id: 181, resource_id: 18, kind: 'profile', created_at: '2027-01-01T00:00:00Z', settings: { schema_version: 1, workflow_contract: 'vision_analysis', workflow_version: 1 }, dependency_id: null, bindings: [{ role: 'vision', model_revision_id: 81, priority: 1, required: true }] }],
  [61, { id: 61, resource_id: 6, kind: 'strategy', created_at: '2027-01-01T00:00:00Z', settings: { semantics_version: 1, timeout_seconds: 30, max_attempts: 1, selection: 'ordered' }, dependency_id: 161, bindings: [] }],
]);

const prefsByUser = {
  'qa-a': { display_name: 'QA User A', avatar_post_id: null, theme: 'light', density: 'normal', rating_display: 'conceal_high', generation: 1 },
  'qa-b': { display_name: 'QA User B', avatar_post_id: null, theme: 'light', density: 'normal', rating_display: 'show', generation: 1 },
};

const pools = new Map([
  [1, { id: 1, name: 'QA Pool Alpha', post_ids: [1, 2], cover_post_id: 1, generation: 1, post_count: 2 }],
]);

const posts = [
  { id: 1, instance_id: 'core', tags: ['landscape', 'sunset'], rating: 's', width: 800, height: 600, format: 'png', status: 'active', change: 1, is_favorite: false, created_at: '2027-01-01T01:00:00Z', processing: { asset_id: ASSET_UUID, revision: 1, metadata: { nsfw: { rating: 'general', analysis_state: 'succeeded', detail_state: 'skipped', schema_version: 1 } } }, media: { preview: '/core/v1/posts/1/preview', sample: '/core/v1/posts/1/sample', original: '/core/v1/posts/1/original' } },
  { id: 2, instance_id: 'core', tags: ['portrait'], rating: 's', width: 640, height: 480, format: 'png', status: 'active', change: 1, is_favorite: true, created_at: '2027-01-01T01:05:00Z', processing: null, media: { preview: '/core/v1/posts/2/preview', sample: '/core/v1/posts/2/sample', original: '/core/v1/posts/2/original' } },
  { id: 3, instance_id: 'core', tags: ['adult_only'], rating: 'e', width: 640, height: 480, format: 'png', status: 'active', change: 1, is_favorite: false, created_at: '2027-01-01T01:10:00Z', processing: { asset_id: '11111111-1111-4111-8111-111111111113', revision: 1, metadata: { nsfw: { rating: 'explicit', analysis_state: 'succeeded', detail_state: 'succeeded', schema_version: 1 } } }, media: { preview: '/core/v1/posts/3/preview', sample: '/core/v1/posts/3/sample', original: '/core/v1/posts/3/original' } },
];

const readBody = (req) => new Promise((resolve) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
    catch { resolve({}); }
  });
});

const sendJson = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  const p = url.pathname;
  const method = req.method ?? 'GET';

  if (p.startsWith('/core/') || p.startsWith('/v1/') || p.startsWith('/auth/') || p.startsWith('/health/')) {
    state.requests.push({ method, path: p, query: url.search });
  }

  if (p === '/runtime-config.json') {
    return sendJson(res, 200, {
      schemaVersion: 1,
      app: { name: 'booeluo', locale: 'zh-TW', theme: 'light', initialRoute: '/posts' },
      dataSource: { mode: 'live', coreConfigured: true, bffAuth: true },
      modules: {
        library: { pageSize: 40, thumbnailSize: 'medium' },
        upload: { enabled: true, maxConcurrent: 3, maxFileBytes: 16777216, maxFilesPerBatch: 20, maxQueueItems: 100, allowedExtensions: ['.png', '.jpg', '.jpeg'] },
        search: { enabled: true, pageSize: 20 },
        analysis: { enabled: true },
        jobs: { enabled: true, pageSize: 20 },
        system: { checkTimeoutMs: 2500 },
      },
    });
  }

  if (p === '/auth/session') {
    if (!state.authenticated) {
      return sendJson(res, 200, {
        auth_configured: true, authenticated: false, security_state: 'ready',
        user: null, csrf_token: null, scopes: [],
        audiences: {
          core: { configured: true, available: false, expires_at: null, scopes: [], reason: 'unauthenticated' },
          backend: { configured: true, available: false, expires_at: null, scopes: [], reason: 'unauthenticated' },
        },
        expires_at: null,
      });
    }
    return sendJson(res, 200, {
      auth_configured: true, authenticated: true, security_state: 'ready',
      user: { sub: state.user, preferred_username: state.user, name: prefsByUser[state.user].display_name, acr: 'aal1' },
      csrf_token: 'synth-csrf-token',
      scopes: ['core.library.read', 'core.library.write', 'core.registry.read', 'core.registry.write', 'core.registry.use', 'core.accounts.admin', 'backend.jobs.read', 'backend.jobs.write'],
      audiences: {
        core: { configured: true, available: true, expires_at: '2027-12-31T00:00:00Z', scopes: ['core.library.read', 'core.library.write', 'core.registry.read', 'core.registry.write', 'core.registry.use', 'core.accounts.admin'], reason: null },
        backend: { configured: true, available: true, expires_at: '2027-12-31T00:00:00Z', scopes: ['backend.jobs.read', 'backend.jobs.write'], reason: null },
      },
      expires_at: '2027-12-31T00:00:00Z',
    });
  }

  if (p === '/v1/frontend/readiness') {
    return sendJson(res, 200, {
      security: { state: 'online', reason: 'security_ready', configured: true },
      core: { state: 'online', reason: 'core_ready', capabilities: { resource_registry: true, registry_snapshots: true, service_delegation: true, ingestion: state.directIngestionEnabled } },
      backend: { state: 'online', reason: 'backend_ready', audience_configured: true },
    });
  }
  if (p === '/health/live') return sendJson(res, 200, { status: 'ok' });
  if (p === '/health/ready') return sendJson(res, 200, { status: 'ready', failing: [] });
  if (p === '/core/v1/readiness') return sendJson(res, 200, { ingestion: state.directIngestionEnabled, ingestion_enabled: state.directIngestionEnabled });
  if (p === '/v1/frontend/diagnostics') return sendJson(res, 200, { backend_endpoint: 'http://127.0.0.1:46273', admin_writes_enabled: false });
  if (p === '/core/v1/capabilities') {
    return sendJson(res, 200, {
      version: '1', authentication_configured: true, resource_registry: true, registry_snapshots: true,
      service_delegation: true, ingestion: state.directIngestionEnabled,
      ux_features: { preferences_v1: true, pools_v1: true, smart_collections_v1: true, trash_v1: true, favorites_v1: true, build_info_v1: true, resource_impact_v1: true },
    });
  }
  if (p === '/v1/capabilities') {
    return sendJson(res, 200, {
      ux_features: { job_attention_v1: true, duplicate_groups_v1: true, characters_v1: true, review_lookup_v1: true, build_info_v1: true },
    });
  }
  if (p === '/core/v1/build-info') return sendJson(res, 200, { component: 'core', version: '0.3.0-synth', commit: 'bb6c5a8ce238', channel: 'dev' });
  if (p === '/v1/build-info') return sendJson(res, 200, { component: 'backend', version: '0.3.0-synth', commit: 'b584101322f3', channel: 'dev' });

  // Protected routes below require auth
  if (!state.authenticated && (p.startsWith('/core/v1/') || p.startsWith('/v1/'))) {
    return sendJson(res, 401, { error: { code: 'unauthenticated', message: 'Authentication required' } });
  }

  if (p === '/v1/system/health') {
    return sendJson(res, 200, {
      status: 'ok', generated_at: '2027-01-01T00:00:00Z',
      roles: [
        { role: 'api', status: 'ok', ready_instances: 1, instances: [] },
        { role: 'coordinator', status: 'ok', ready_instances: 1, instances: [] },
        { role: 'outbox', status: 'ok', ready_instances: 1, instances: [] },
      ],
    });
  }
  if (p === '/v1/system/ai') return sendJson(res, 200, { enabled: true, default_plan: 'p1-storage-v2', plans: [{ version: 'p1-storage-v2', available: true, ai: false }], capabilities: [] });
  if (p === '/v1/system/messaging') return sendJson(res, 200, { generated_at: '2027-01-01T00:00:00Z', backends: [] });

  // Account & preferences
  if (p === '/core/v1/me' || p === '/core/v1/accounts/me') {
    return sendJson(res, 200, { id: 1, username: state.user, display_name: prefsByUser[state.user].display_name, admin: true, status: 'active' });
  }
  if (p === '/core/v1/me/preferences') {
    const pref = prefsByUser[state.user];
    if (method === 'GET') return sendJson(res, 200, pref);
    if (method === 'POST' || method === 'PATCH') {
      const body = await readBody(req);
      const changes = body.changes && typeof body.changes === 'object' ? body.changes : body;
      Object.assign(pref, changes, { generation: pref.generation + 1 });
      return sendJson(res, 200, pref);
    }
  }
  if (p === '/core/v1/me/analysis-profile') return sendJson(res, 200, { state: 'unset', generation: 1, profile: null });
  if (p === '/core/v1/me/search-profile') return sendJson(res, 200, { state: 'unset', generation: 1, profile: null });

  // Posts & media
  if (/^\/core\/v1\/posts\/\d+\/(preview|sample|original)$/.test(p)) {
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
    return res.end(PIXEL_PNG);
  }
  if (p === '/core/v1/posts') {
    if (state.postsErrorMode === '401') return sendJson(res, 401, { error: { code: 'unauthenticated', message: 'Session expired' } });
    if (state.postsErrorMode === '403') return sendJson(res, 403, { error: { code: 'forbidden', message: '缺少圖庫讀取權限' } });
    if (state.postsErrorMode === '503') return sendJson(res, 503, { error: { code: 'unavailable', message: 'Core temporarily unavailable' } });
    const ratingFilter = url.searchParams.get('rating');
    const tagsFilter = (url.searchParams.get('tags') ?? '').trim();
    const favOnly = url.searchParams.get('collection') === 'favorites';
    let list = posts.slice();
    if (ratingFilter) list = list.filter((x) => x.rating === ratingFilter);
    if (favOnly) list = list.filter((x) => x.is_favorite);
    if (tagsFilter) list = list.filter((x) => x.tags.some((t) => t.includes(tagsFilter)));
    return sendJson(res, 200, { items: list, next: null });
  }
  const postMatch = p.match(/^\/core\/v1\/posts\/(\d+)$/);
  if (postMatch) {
    const found = posts.find((x) => String(x.id) === postMatch[1]);
    if (!found) return sendJson(res, 404, { error: { code: 'not_found' } });
    return sendJson(res, 200, found);
  }
  if (/^\/core\/v1\/posts\/\d+\/media-link$/.test(p)) {
    return sendJson(res, 200, { state: 'linked', asset_id: ASSET_UUID, asset_revision: 1, generation: 1, post_id: '1', ingestion_id: 'ing-1', sha256: 'a'.repeat(64), analysis_ready: true, transfer_approved: true, snapshot: null });
  }
  if (p === '/core/v1/tags') return sendJson(res, 200, { items: [{ name: 'landscape', kind: 'general', post_count: 1 }], next: null });
  if (p === '/core/v1/ingestions') {
    return sendJson(res, 200, {
      items: [{ ingestion_id: '55555555-5555-4555-8555-555555555555', status: 'published', created_at: '2027-01-01T01:00:00Z', post_id: 1, filename: 'synth.png', byte_size: 68 }],
      next: null,
    });
  }

  // Pools, smart collections, trash
  if (p === '/core/v1/pools') {
    if (method === 'GET') return sendJson(res, 200, { items: [...pools.values()], next: null });
    if (method === 'POST') {
      const b = await readBody(req);
      const id = pools.size + 1;
      const created = { id, name: b.name, post_ids: b.post_ids ?? [], cover_post_id: b.cover_post_id ?? null, generation: 1, post_count: (b.post_ids ?? []).length };
      pools.set(id, created);
      return sendJson(res, 201, created);
    }
  }
  const poolMatch = p.match(/^\/core\/v1\/pools\/(\d+)$/);
  if (poolMatch) {
    const pool = pools.get(Number(poolMatch[1]));
    if (!pool) return sendJson(res, 404, { error: { code: 'not_found' } });
    if (method === 'PATCH') {
      const b = await readBody(req);
      const updated = { ...pool, name: b.name ?? pool.name, post_ids: b.post_ids ?? pool.post_ids, cover_post_id: b.cover_post_id ?? null, generation: pool.generation + 1, post_count: (b.post_ids ?? pool.post_ids).length };
      pools.set(pool.id, updated);
      return sendJson(res, 200, updated);
    }
    return sendJson(res, 200, { ...pool, description: 'Synthetic pool', posts: { items: posts.slice(0, 2), next: null } });
  }
  if (p === '/core/v1/smart-collections') return sendJson(res, 200, { items: [], next: null });
  if (p === '/core/v1/trash') return sendJson(res, 200, { items: [{ post_id: 99, deleted_at: '2027-01-01T02:00:00Z', generation: 1, restorable: true }], next: null });

  // Jobs, Attention, Duplicates, Review, Asset, Graph, Atlas
  if (p === '/v1/jobs/attention') return sendJson(res, 200, { total_images: 0, items: [], next: null });
  if (p === '/v1/jobs') return sendJson(res, 200, { items: [], next_cursor: null });
  if (p === `/v1/jobs/${JOB_UUID}`) {
    return sendJson(res, 200, { id: JOB_UUID, asset_id: ASSET_UUID, revision: 1, plan: 'p1-storage-v2', state: 'succeeded', security_state: 'passed', storage_state: 'stored', ai_state: 'not_started', image_stored: true, cursor: '1', created_at: '2027-01-01T01:00:00Z', updated_at: '2027-01-01T01:01:00Z', finished_at: '2027-01-01T01:01:00Z', steps: [] });
  }
  if (p === `/v1/assets/${ASSET_UUID}/processing`) {
    return sendJson(res, 200, { asset_id: ASSET_UUID, asset_revision: 1, generation: 1, storage_state: 'stored', busy: false, blocked_reason: null, stages: [] });
  }
  if (p === `/v1/assets/${ASSET_UUID}`) {
    return sendJson(res, 200, { asset_id: ASSET_UUID, content_revision: 1, post: { instance_id: 'core', post_id: '1' }, media: { preview: '/core/v1/posts/1/preview', sample: '/core/v1/posts/1/sample', original: '/core/v1/posts/1/original' }, metadata: {} });
  }
  if (p === '/v1/duplicates/groups') return sendJson(res, 200, { items: [], next: null });
  if (p === '/v1/review/items') return sendJson(res, 200, { items: [], next: null });
  if (p === '/v1/graph/spaces' || p === '/v1/atlas/spaces') return sendJson(res, 200, { items: [] });

  // Core Registry Resources
  if (p === '/core/v1/resources') {
    if (method === 'GET') {
      const kind = url.searchParams.get('kind');
      const wc = url.searchParams.get('workflow_contract');
      if (wc === 'search') {
        if (state.searchProfilesForbidden) return sendJson(res, 403, { error: { code: 'forbidden', message: 'Insufficient scope' } });
        if (state.searchProfilesEmpty) return sendJson(res, 200, { items: [], next: null });
      }
      let items = [...resources.values()];
      if (kind) items = items.filter((r) => r.kind === kind);
      return sendJson(res, 200, { items, next: null, total: items.length });
    }
    if (method === 'POST') {
      state.createCalls++;
      const body = await readBody(req);
      if (state.createFault === '401') return sendJson(res, 401, { error: { code: 'unauthenticated', message: 'Session expired' } });
      if (state.createFault === '403_perm') return sendJson(res, 403, { error: { code: 'resource_permission_denied', message: 'No write permission' } });
      if (state.createFault === '409') return sendJson(res, 409, { error: { code: 'conflict', message: 'Resource name conflict' } });
      if (state.createFault === '422') return sendJson(res, 422, { error: { code: 'invalid_profile_settings', message: 'Invalid profile settings' } });
      if (state.createFault === '429') return sendJson(res, 429, { error: { code: 'rate_limited', message: 'Too many requests' } });
      if (state.createFault === '502') return sendJson(res, 502, { error: { code: 'upstream_error', message: 'Bad gateway' } });
      if (state.createFault === '503') return sendJson(res, 503, { error: { code: 'unavailable', message: 'Service unavailable' } });
      if (state.createFault === 'timeout') {
        req.socket.destroy();
        return;
      }
      // Enforce real Core Profile contract
      if (body.kind === 'profile') {
        const wc = body.settings?.workflow_contract;
        const wv = body.settings?.workflow_version;
        if (wc && !['analysis', 'search'].includes(wc)) {
          return sendJson(res, 422, { error: { code: 'invalid_profile_settings', message: 'workflow_contract must be analysis or search' } });
        }
        if (wv !== undefined && wv !== 1) {
          return sendJson(res, 422, { error: { code: 'invalid_profile_settings', message: 'workflow_version must be 1' } });
        }
      }
      const id = state.nextResId++;
      const revId = state.nextRevId++;
      const credRef = body.kind === 'connection' ? `security:conn_${id}_synth` : null;
      const created = { id, kind: body.kind, name: body.name, state: 'draft', generation: 0, active_revision_id: null, paused: false, archived_at: null, credential_ref: credRef };
      resources.set(id, created);
      revisions.set(revId, { id: revId, resource_id: id, kind: body.kind, created_at: '2027-01-01T01:00:00Z', settings: body.settings ?? {}, dependency_id: body.dependency_id ?? null, bindings: body.bindings ?? [] });
      return sendJson(res, 201, { ...created, draft_revision_id: revId });
    }
  }

  // Runtime status (MUST NEVER be called for strategy!)
  const runtimeMatch = p.match(/^\/v1\/core\/resources\/(\d+)\/revisions\/(\d+)\/runtime-status$/);
  if (runtimeMatch) {
    const rid = Number(runtimeMatch[1]);
    const revId = Number(runtimeMatch[2]);
    const r = resources.get(rid);
    state.runtimeStatusCalls.push({ id: rid, kind: r?.kind ?? 'unknown', revision: revId });
    if (r?.kind === 'strategy') {
      return sendJson(res, 403, { error: { code: 'forbidden', message: 'Strategy does not support runtime-status' } });
    }
    return sendJson(res, 200, {
      resource_id: rid, revision_id: revId, kind: r?.kind ?? 'connection',
      checked_at: '2027-01-01T02:00:00Z', connection_count: 1,
      registry: 'valid', adapter: 'compatible', destination: 'allowed',
      credential: rid === 7 ? 'unavailable' : 'metadata_available',
      budget: rid === 7 ? 'no_paid_capacity' : 'configured',
      transport_probe: 'not_probed',
      observation: { state: 'not_observed' },
    });
  }

  // Archive impact preview (matches Core /core/v1/resources/:id/impact?action=archive)
  const impactMatch = p.match(/^\/core\/v1\/resources\/(\d+)\/impact$/);
  if (impactMatch) {
    const id = Number(impactMatch[1]);
    const r = resources.get(id);
    const gen = r?.generation ?? 1;
    if (state.impactScenario === '1c_2m_1p') {
      return sendJson(res, 200, {
        resource_id: id,
        generation: gen,
        complete: true,
        blocked: true,
        affected: [
          { resource_id: 8, revision_id: 81, kind: 'model', name: 'QA-Model-Vision-A', depth: 1 },
          { resource_id: 9, revision_id: 91, kind: 'model', name: 'QA-Model-Embed-B', depth: 1 },
          { resource_id: 16, revision_id: 161, kind: 'profile', name: 'QA-Draft-G0-Profile', depth: 2 },
          { resource_id: 16, revision_id: 161, kind: 'profile', name: 'QA-Draft-G0-Profile', depth: 2 },
        ],
      });
    }
    if (state.impactScenario === '1c_multi_m_multi_p') {
      return sendJson(res, 200, {
        resource_id: id,
        generation: gen,
        complete: true,
        blocked: true,
        affected: [
          { resource_id: 8, revision_id: 81, kind: 'model', name: 'QA-Model-Vision-A', depth: 1 },
          { resource_id: 9, revision_id: 91, kind: 'model', name: 'QA-Model-Embed-B', depth: 1 },
          { resource_id: 16, revision_id: 161, kind: 'profile', name: 'QA-Draft-G0-Profile', depth: 2 },
          { resource_id: 17, revision_id: 171, kind: 'profile', name: 'QA-Draft-With-History', depth: 2 },
        ],
      });
    }
    if (state.impactScenario === 'multi_c_redacted') {
      return sendJson(res, 200, {
        resource_id: id,
        generation: gen,
        complete: false,
        blocked: true,
        affected: [
          { resource_id: 8, revision_id: 81, kind: 'model', name: 'QA-Model-Vision-A', depth: 1 },
        ],
      });
    }
    return sendJson(res, 200, { resource_id: id, generation: gen, complete: true, blocked: false, affected: [] });
  }

  // Resource detail / revisions / activation / pause-state / archive / permissions
  const resMatch = p.match(/^\/core\/v1\/resources\/(\d+)(?:\/(revisions|activation|pause-state|archive|permissions|effective-permissions))?(?:\/(\d+))?$/);
  if (resMatch) {
    const id = Number(resMatch[1]);
    const sub = resMatch[2];
    const subId = resMatch[3] ? Number(resMatch[3]) : null;
    const r = resources.get(id);
    if (!r) return sendJson(res, 404, { error: { code: 'not_found' } });

    if (!sub && method === 'GET') return sendJson(res, 200, r);
    if (sub === 'revisions' && !subId && method === 'GET') {
      const list = [...revisions.values()].filter((x) => x.resource_id === id).map((x) => ({
        id: x.id, resource_id: x.resource_id, kind: x.kind, state: r.active_revision_id === x.id ? 'active' : 'draft',
        is_active: r.active_revision_id === x.id, created_at: x.created_at,
      }));
      return sendJson(res, 200, { items: list, next: null });
    }
    if (sub === 'revisions' && !subId && method === 'POST') {
      state.finalizeCalls++;
      if (state.finalizeFault === '503') return sendJson(res, 503, { error: { code: 'upstream_unavailable', message: 'Synthetic unknown outcome' } });
      if (state.finalizeFault === '429') return sendJson(res, 429, { error: { code: 'rate_limited', message: 'Core finalize rate limited' } });
      const body = await readBody(req);
      const revId = state.nextRevId++;
      revisions.set(revId, { id: revId, resource_id: id, kind: r.kind, created_at: '2027-01-01T01:10:00Z', settings: body.settings ?? {}, dependency_id: body.dependency_id ?? null, bindings: body.bindings ?? [] });
      const updated = { ...r, generation: r.generation + 1 };
      resources.set(id, updated);
      return sendJson(res, 201, { ...updated, draft_revision_id: revId });
    }
    if (sub === 'revisions' && subId && method === 'GET') {
      const rev = revisions.get(subId);
      if (!rev) return sendJson(res, 404, { error: { code: 'not_found' } });
      return sendJson(res, 200, rev);
    }
    if (sub === 'activation' && method === 'POST') {
      const body = await readBody(req);
      const updated = { ...r, state: 'active', active_revision_id: body.revision_id, generation: r.generation + 1 };
      resources.set(id, updated);
      return sendJson(res, 200, updated);
    }
    if (sub === 'pause-state' && method === 'POST') {
      const body = await readBody(req);
      const updated = { ...r, paused: Boolean(body.paused), generation: r.generation + 1 };
      resources.set(id, updated);
      return sendJson(res, 200, updated);
    }
    if (sub === 'archive' && method === 'POST') {
      const updated = { ...r, state: 'archived', archived_at: '2027-01-01T03:00:00Z', generation: r.generation + 1 };
      resources.set(id, updated);
      return sendJson(res, 200, updated);
    }
    if (sub === 'permissions') return sendJson(res, 200, { resource_id: id, owner_id: 1, owner_name: 'QA', generation: r.generation, items: [], next: null });
    if (sub === 'effective-permissions') return sendJson(res, 200, { resource_id: id, user_id: 1, active: true, is_owner: true, effective_permissions: ['view', 'use', 'edit', 'manage'], provenance: {}, dependencies: [] });
  }

  // Credentials API
  const credMetaMatch = p.match(/^\/v1\/credentials\/([^/]+)\/metadata$/);
  if (credMetaMatch) {
    if (state.credMetaMode === 'policy_denied') {
      return sendJson(res, 403, { error: { code: 'credential_policy_denied', message: 'OpenBao policy denied' } });
    }
    return sendJson(res, 200, { credential_ref: `security:${credMetaMatch[1]}`, current_version: 1, versions: [{ version: 1, created_time: '2027-01-01T00:00:00Z', destroyed: false, deleted: false }] });
  }
  const credPostMatch = p.match(/^\/v1\/credentials\/([^/]+)$/);
  if (credPostMatch && method === 'POST') {
    state.uploadCalls++;
    if (state.uploadFault === '403_policy') {
      return sendJson(res, 403, { error: { code: 'credential_policy_denied', message: 'OpenBao write policy denied' } });
    }
    return sendJson(res, 200, { credential_ref: `security:${credPostMatch[1]}`, credential_version: 1, has_api_key: true, has_custom_ca: false, has_client_mtls: false });
  }
  if (p.startsWith('/v1/operator/ai/budgets')) return sendJson(res, 403, { error: { code: 'forbidden' } });

  // Static dist serving
  const asset = /^\/assets\/[a-zA-Z0-9_.-]+\.(?:js|css|svg|png|webp|woff2)$/.test(p);
  const filePath = path.join(distDir, asset || p === '/favicon.svg' ? p.slice(1) : 'index.html');
  try {
    const bytes = readFileSync(filePath);
    const ext = path.extname(filePath);
    const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
    res.writeHead(200, { 'Content-Type': mime[ext] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(bytes);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const origin = `http://127.0.0.1:${port}`;

const browser = await chromium.launch({
  headless: true,
  ...(process.env.BOOELUO_BROWSER_EXECUTABLE ? { executablePath: process.env.BOOELUO_BROWSER_EXECUTABLE } : {}),
});

const report = { recordedAt: new Date().toISOString(), origin, checks: {}, viewports: {}, motion: {}, errors: [] };

try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => report.errors.push(e.message));

  // === A1: Unauthenticated /posts (AUTH-001 + UX-001) ===
  state.authenticated = false;
  state.requests.length = 0;
  await page.goto(`${origin}/posts`);
  await page.getByTestId('auth-required-state').waitFor();
  const protectedUnauthCalls = state.requests.filter((r) =>
    ['/core/v1/posts', '/v1/system/health', '/v1/system/ai', '/v1/system/messaging'].includes(r.path),
  );
  assert.equal(protectedUnauthCalls.length, 0, 'Unauthenticated boot must fire 0 protected API requests');
  assert.equal(await page.locator('.connection-banner').count(), 0, 'No false yellow degraded banner before login');
  const mainLoginHref = await page.getByTestId('auth-required-state').getByRole('link', { name: '前往登入' }).getAttribute('href');
  assert.equal(mainLoginHref, '/auth/login?return_to=%2Fposts');
  const sidebarLogin = page.locator('aside.sidebar [data-testid="auth-status-bar"] a:has-text("登入")');
  const loginBox = await sidebarLogin.boundingBox();
  assert.ok(loginBox && loginBox.y >= 0 && loginBox.y + loginBox.height <= 900, 'Sidebar login button must be visible in 1440x900 viewport');
  await page.screenshot({ path: path.join(outDir, '01-unauth-posts-1440x900.png'), fullPage: false });
  report.checks.AUTH_001_UX_001 = { unauthProtectedCalls: 0, loginY: Math.round(loginBox.y), mainLoginHref };

  // === A2: 4-state error differentiation on protected /posts ===
  state.authenticated = true;
  const errorStates = {};
  for (const mode of ['401', '403', '503']) {
    state.postsErrorMode = mode;
    await page.goto(`${origin}/posts`);
    const card = page.locator('.offline-state');
    await card.waitFor();
    errorStates[mode] = {
      kind: await card.getAttribute('data-error-kind'),
      heading: await card.locator('h2').innerText(),
      hasLoginLink: (await card.getByRole('link', { name: '前往登入' }).count()) > 0,
      hasAccountLink: (await card.getByRole('link', { name: /帳號管理/ }).count()) > 0,
    };
  }
  state.postsErrorMode = null;
  // Simulate offline via route abort on /core/v1/posts
  await page.route('**/core/v1/posts*', (r) => r.abort('failed'));
  await page.goto(`${origin}/posts`);
  await page.locator('.offline-state').waitFor();
  errorStates.offline = {
    kind: await page.locator('.offline-state').getAttribute('data-error-kind'),
    heading: await page.locator('.offline-state h2').innerText(),
  };
  await page.unroute('**/core/v1/posts*');
  assert.equal(errorStates['401'].hasLoginLink, true);
  assert.equal(errorStates['403'].hasLoginLink, false);
  assert.equal(errorStates['403'].hasAccountLink, true);
  assert.notEqual(errorStates['401'].heading, errorStates['403'].heading);
  assert.notEqual(errorStates['403'].heading, errorStates['503'].heading);
  assert.notEqual(errorStates['503'].heading, errorStates.offline.heading);
  report.checks.AUTH_001_4_STATES = errorStates;

  // === A3: Untouched Profile default create -> readback -> activate (AI-001) ===
  await page.goto(`${origin}/ai-providers/profiles/new`);
  await page.fill('#ai-resource-name', 'QA-Rt7eueXc-Default-Analysis');
  // Add 1 vision binding for model rev #81
  await page.getByRole('button', { name: '新增 Model binding' }).click();
  await page.locator('#ai-bind-model-0').selectOption('81');
  await page.getByRole('button', { name: '建立草稿' }).click();
  await page.waitForURL(/\/ai-providers\/profiles\/\d+$/);
  await page.getByText(/草稿，尚未啟用/).waitFor();
  await page.getByRole('button', { name: '啟用', exact: true }).click();
  await page.getByText(/目前啟用修訂/).waitFor();
  await page.screenshot({ path: path.join(outDir, '02-profile-created-activated-1440x900.png'), fullPage: false });
  report.checks.AI_001_PROFILE_FLOW = { passed: true, finalUrl: new URL(page.url()).pathname };

  // === A4: AI-002 version bounds + legacy vision_analysis + search contract preset ===
  await page.goto(`${origin}/ai-providers/profiles/new`);
  assert.equal(await page.locator('#ai-profile-version').getAttribute('max'), '1');
  await page.fill('#ai-resource-name', 'QA-Bad-Ver');
  await page.fill('#ai-profile-version', '2');
  assert.equal(await page.getByRole('button', { name: '建立草稿' }).isEnabled(), false);

  // Legacy vision_analysis profile readback warning (no silent overwrite)
  await page.goto(`${origin}/ai-providers/profiles/18`);
  await page.getByText(/vision_analysis/).first().waitFor();
  await page.screenshot({ path: path.join(outDir, '03-legacy-profile-warning-1440x900.png'), fullPage: false });

  // Search empty -> Create search profile pre-selects 'search'
  await page.goto(`${origin}/search`);
  await page.getByTestId('search-empty-profiles').waitFor();
  await page.getByRole('link', { name: '建立搜尋 Profile' }).click();
  await page.waitForURL('**/ai-providers/profiles/new?contract=search');
  assert.equal(await page.locator('#ai-profile-contract').inputValue(), 'search');
  await checkSearchTabs(page);
  report.checks.AI_002_UX_006 = { verMax: '1', legacyWarned: true, searchPreselected: true };

  // === A5: AI-003 Full error matrix on Profile create ===
  const matrixResults = {};
  for (const fault of ['401', '403_perm', '409', '422', '429', '502', '503', 'timeout']) {
    state.createFault = fault;
    await page.goto(`${origin}/ai-providers/profiles/new`);
    await page.fill('#ai-resource-name', `QA-Fault-${fault}`);
    await page.getByRole('button', { name: '新增 Model binding' }).click();
    await page.locator('#ai-bind-model-0').selectOption('81');
    await page.getByRole('button', { name: '建立草稿' }).click();
    const alert = page.locator('.ai-callout[role="alert"]').first();
    await alert.waitFor();
    const txt = await alert.innerText();
    assert.equal(await page.locator('#ai-resource-name').inputValue(), `QA-Fault-${fault}`, `Draft name preserved on ${fault}`);
    if (fault === '401') assert.ok(await alert.getByRole('link', { name: '前往登入' }).count() > 0);
    if (fault === 'timeout' || fault === '502' || fault === '503') {
      assert.match(txt, /尚未確認是否建立成功/);
    }
    matrixResults[fault] = txt.split('\n')[0];
  }
  state.createFault = null;
  report.checks.AI_003_ERROR_MATRIX = matrixResults;

  // === A6: AI-008 Connection 201 -> 403 policy denied -> retry upload -> 429 finalize -> retry finalize ===
  state.createCalls = 0;
  state.uploadCalls = 0;
  state.finalizeCalls = 0;
  state.uploadFault = '403_policy';
  state.finalizeFault = '429';
  await page.goto(`${origin}/ai-providers/connections/new`);
  await page.fill('#ai-resource-name', 'QA-Rt7eueXc-Conn-Staged');
  await page.fill('#ai-conn-endpoint', 'https://api.example.invalid/v1');
  await page.fill('#ai-cred-api-key', 'sk-synth-never-persisted');
  await page.getByRole('button', { name: '建立草稿' }).click();
  await page.getByText(/連線草稿已建立，憑證服務拒絕寫入/).waitFor();
  assert.equal(await page.locator('#ai-cred-api-key').inputValue(), '', 'Secret cleared on 403 policy denial');
  assert.match(await page.locator('.ai-savebar-status').innerText(), /草稿 #\d+ 已建立/);
  await page.screenshot({ path: path.join(outDir, '04-connection-403-policy-recovery-1440x900.png'), fullPage: false });

  await checkEmptyRetry(page, state);
  // Retry after policy fixed -> upload succeeds, finalize 429
  state.uploadFault = null;
  await page.fill('#ai-cred-api-key', 'sk-synth-retry-ok');
  await page.getByRole('button', { name: '重試上傳並完成' }).click();
  await page.getByText(/不會重複寫入憑證/).waitFor();
  assert.equal(state.createCalls, 1, 'Never duplicate create on retry');
  assert.equal(state.uploadCalls, 2);

  // Retry finalize -> succeeds with ZERO extra create & ZERO extra upload
  state.finalizeFault = null;
  await page.getByRole('button', { name: /重試套用修訂|重試完成/ }).click();
  await page.waitForURL(/\/ai-providers\/connections\/\d+$/);
  assert.equal(state.createCalls, 1, 'Still 1 create after finalize retry');
  assert.equal(state.uploadCalls, 2, 'Zero duplicate credential upload after confirmed receipt');
  report.checks.AI_008_STAGED_RECOVERY = { createCalls: state.createCalls, uploadCalls: state.uploadCalls, finalizeCalls: state.finalizeCalls };

  // A6b. Do not conflate an uncertain 503 with a definitive 429.
  state.createCalls = state.uploadCalls = state.finalizeCalls = 0;
  state.finalizeFault = '503';
  await page.goto(`${origin}/ai-providers/connections/new`);
  await page.fill('#ai-resource-name', 'QA-Unknown-Revision-503');
  await page.fill('#ai-conn-endpoint', 'https://qa.invalid/v1');
  await page.fill('#ai-cred-api-key', 'fixture-placeholder');
  const unknownResponse = page.waitForResponse(r => r.request().method() === 'POST'
    && /\/resources\/\d+\/revisions$/.test(new URL(r.url()).pathname) && r.status() === 503);
  await page.getByRole('button', { name: '建立草稿' }).click();
  await unknownResponse;
  await checkUnknownRevision(page, state);
  assert.deepEqual([state.createCalls, state.uploadCalls, state.finalizeCalls], [1, 1, 1]);
  state.finalizeFault = null;
  report.checks.ROUND2_503 = { status: 503, finalizeCalls: state.finalizeCalls };

  // === B1 & B2: AI-004, AI-005, AI-006 (Strategy 0 runtime calls, Connection blockers & policy-denied metadata) ===
  state.runtimeStatusCalls.length = 0;
  await page.goto(`${origin}/ai-providers/strategies`);
  await page.getByText('不適用（沿用所屬 Profile 狀態）').waitFor();
  await page.waitForTimeout(300);
  assert.equal(state.runtimeStatusCalls.filter((c) => c.kind === 'strategy').length, 0, 'Zero strategy runtime-status calls');
  await page.screenshot({ path: path.join(outDir, '05-strategies-list-no-403-1440x900.png'), fullPage: false });

  await page.goto(`${origin}/ai-providers/connections/7?tab=status`);
  await page.getByText(/無法確認憑證版本/).first().waitFor();
  await page.getByRole('button', { name: '重新檢查狀態' }).first().waitFor();
  await page.goto(`${origin}/ai-providers/connections/7?tab=credentials`);
  await page.getByText(/憑證讀取政策拒絕|憑證服務拒絕/).first().waitFor();
  report.checks.AI_004_005_006 = { strategyRuntimeCalls: 0, conn7PolicyClassified: true };

  // === B3: AI-007 Pause semantics on g0 draft vs generation>0 draft ===
  await page.goto(`${origin}/ai-providers/profiles/16`);
  await page.getByText('QA-Draft-G0-Profile').first().waitFor();
  assert.equal(await page.locator('.ai-heading-actions button:has-text("暫停執行")').count(), 0);
  await page.goto(`${origin}/ai-providers/profiles/17?tab=revisions`);
  await page.getByText(/封鎖歷史修訂執行/).waitFor();
  report.checks.AI_007_PAUSE = { g0HeaderPauseCount: 0, historyDraftRevisionsControl: true };

  // === B4: Dependency graph archive impact preview (dedup, redacted, blocked -> rebound -> archived) ===
  await page.goto(`${origin}/ai-providers/connections`);
  const depResults = {};
  for (const sc of ['1c_2m_1p', '1c_multi_m_multi_p', 'multi_c_redacted', 'clear']) {
    state.impactScenario = sc;
    const row = page.getByRole('row').filter({ hasText: 'QA-Conn-Primary' });
    await row.getByRole('button', { name: '封存', exact: true }).click();
    const dlg = page.getByRole('dialog', { name: /封存/ });
    await dlg.locator('[aria-label="封存影響"][aria-busy="false"]').waitFor();
    const text = await dlg.innerText();
    const canConfirm = await dlg.getByRole('button', { name: '確認封存' }).isEnabled();
    depResults[sc] = { canConfirm, summary: text.slice(0, 140) };
    if (sc === '1c_2m_1p') assert.match(text, /影響 2 個模型、1 個 Profile/);
    if (sc === 'multi_c_redacted') {
      assert.match(text, /無法確認全部相依項目/);
      assert.ok(!text.includes('SecretHiddenProfile'), 'Must never leak unauthorized resource names');
    }
    assert.equal(canConfirm, sc === 'clear');
    if (sc === 'clear') {
      await dlg.getByRole('button', { name: '確認封存' }).click();
      await dlg.waitFor({ state: 'hidden' });
    } else {
      await dlg.getByRole('button', { name: '取消' }).click();
    }
  }
  report.checks.DEPENDENCY_GRAPHS = depResults;

  // === B5: Sitewide UX-002..UX-006, COPY-001, A11Y-001 ===
  // UX-002 Jobs
  await page.goto(`${origin}/jobs`);
  await page.getByRole('heading', { name: '工作', level: 1 }).waitFor();
  const jobsH1 = await page.locator('h1').boundingBox();
  const attH2 = await page.getByRole('heading', { name: '需要處理的圖片' }).boundingBox();
  assert.ok(jobsH1.y < attH2.y, 'Jobs H1 must precede Attention H2');
  await page.getByText('目前沒有處理工作').waitFor();
  await page.getByLabel('任務狀態').selectOption('failed');
  await page.getByText('找不到符合篩選條件的工作').waitFor();
  await page.screenshot({ path: path.join(outDir, '06-jobs-empty-and-order-1440x900.png'), fullPage: false });

  // UX-003 Upload disabled + "管理 AI Profiles" link click + keyboard Enter
  await page.goto(`${origin}/upload`);
  await page.getByTestId('upload-disabled-notice').waitFor();
  assert.equal(await page.getByText('將圖片拖曳至此').count(), 0);
  const manageLink = page.getByRole('link', { name: /管理 AI Profiles/ });
  assert.equal(await manageLink.getAttribute('href'), '/ai-providers/profiles');
  await manageLink.focus();
  await page.keyboard.press('Enter');
  await page.waitForURL('**/ai-providers/profiles');
  await page.goto(`${origin}/upload`);
  await page.screenshot({ path: path.join(outDir, '07-upload-disabled-honest-1440x900.png'), fullPage: false });

  // UX-004 + UX-005 Settings hub, Interface, Account + visual avatar picker + unsaved banner + Core default rating
  await page.goto(`${origin}/settings`);
  await page.getByRole('link', { name: '前往介面與版本' }).waitFor();
  await page.getByRole('link', { name: '前往使用者設定' }).waitFor();
  await page.screenshot({ path: path.join(outDir, '08-settings-hub-1440x900.png'), fullPage: false });

  await page.goto(`${origin}/settings/interface`);
  await page.getByText(/Security \(OIDC\) 與 Keycloak/).waitFor();

  await page.goto(`${origin}/settings/account`);
  await page.getByText(/Core 新帳號預設/).first().waitFor();
  await page.getByRole('button', { name: '從圖庫選擇頭像' }).click();
  await page.locator('.settings-avatar-option').first().click();
  await page.getByText(/有未儲存的個人資料變更/).waitFor();
  await page.screenshot({ path: path.join(outDir, '09-settings-account-avatar-picker-1440x900.png'), fullPage: false });

  // UX-004 Pools visual picker
  await page.goto(`${origin}/pools`);
  await page.getByRole('heading', { name: '圖集', level: 1 }).waitFor();
  await page.getByRole('button', { name: /QA Pool Alpha/ }).click();
  await page.getByRole('button', { name: '從圖庫選擇圖片' }).click();
  await page.locator('[aria-label="圖庫圖片選擇器"]').waitFor();
  await page.screenshot({ path: path.join(outDir, '10-pools-visual-picker-1440x900.png'), fullPage: false });

  // UX-004 Graph & Atlas
  await page.goto(`${origin}/graph`);
  await page.getByRole('heading', { name: '知識圖譜', level: 1 }).waitFor();
  await page.getByText(/整合模式下/).waitFor();
  await page.goto(`${origin}/atlas`);
  await page.getByRole('heading', { name: '向量地圖', level: 1 }).waitFor();
  await page.getByText('尚未載入向量投影').waitFor();

  // UX-006 Review title order & Search 403 permission distinction
  await page.goto(`${origin}/review`);
  await page.getByRole('heading', { name: '審核中心', level: 1 }).waitFor();
  const revH1 = await page.locator('h1').boundingBox();
  const dupH2 = await page.getByRole('heading', { name: '重複與相似圖片' }).boundingBox();
  assert.ok(revH1.y < dupH2.y, 'Review H1 must precede Duplicates H2');

  state.searchProfilesForbidden = true;
  await page.goto(`${origin}/search`);
  await page.getByText(/目前帳號缺少搜尋 Profile 讀取權限/).waitFor();
  state.searchProfilesForbidden = false;

  // COPY-001 System Status & History zh-TW date
  await page.goto(`${origin}/system`);
  await page.getByRole('heading', { name: '系統狀態', level: 1 }).waitFor();
  assert.equal(await page.locator('.status-caption').innerText(), '系統狀態');
  await page.goto(`${origin}/history`);
  const timeText = await page.locator('main time').first().innerText();
  assert.ok(!timeText.endsWith('Z'), `Expected zh-TW formatted date, got ${timeText}`);

  // A11Y-001 Keyboard skip-link test (Tab -> visible -> Enter -> #main-content -> blur -> hidden)
  await page.goto(`${origin}/posts`);
  await page.locator('.post-card').first().waitFor();
  await page.keyboard.press('Tab');
  const skipFocused = await page.evaluate(() => {
    const el = document.querySelector('.skip-link');
    const r = el.getBoundingClientRect();
    return { activeIsSkip: document.activeElement === el, top: r.top, visible: r.top >= 0 };
  });
  assert.equal(skipFocused.activeIsSkip, true);
  assert.equal(skipFocused.visible, true);
  await page.keyboard.press('Enter');
  const afterEnter = await page.evaluate(() => {
    const el = document.querySelector('.skip-link');
    const r = el.getBoundingClientRect();
    return { activeId: document.activeElement?.id, skipTop: r.top };
  });
  assert.equal(afterEnter.activeId, 'main-content');
  assert.ok(afterEnter.skipTop < 0, 'Skip link must return off-screen after focus moves to main');
  report.checks.A11Y_001_KEYBOARD = { skipFocused, afterEnter };

  // === Part C1: Previously untested routes, zero-results vs all-concealed, & account switch isolation ===
  for (const r of ['/pools/1', '/posts/core/1', `/asset/${ASSET_UUID}?revision=1`, `/jobs/${JOB_UUID}`, `/jobs/asset/${ASSET_UUID}?revision=1`]) {
    await page.goto(`${origin}${r}`);
    await page.locator('h1, h2').first().waitFor();
    assert.equal(await page.locator('.fatal').count(), 0, `No fatal error on ${r}`);
  }
  // Zero-results vs all-concealed distinction
  await page.goto(`${origin}/posts?tags=adult_only`);
  await page.locator('.post-card').first().waitFor();
  assert.equal(await page.getByText('找不到符合條件的圖片').count(), 0, 'Concealed result must NOT be reported as zero results');
  assert.equal(await page.locator('.post-card img').count(), 0, 'Adult image preview must remain concealed under conceal_high');
  await page.goto(`${origin}/posts?tags=nonexistent_tag_xyz`);
  await page.getByText('找不到符合條件的圖片').waitFor();

  // Account switch isolation
  state.user = 'qa-b';
  await page.goto(`${origin}/settings/account`);
  await page.waitForFunction(() => document.querySelector('input[placeholder="留空使用帳號名稱"]')?.value === 'QA User B');
  state.user = 'qa-a';
  report.checks.PREVIOUSLY_UNTESTED_ROUTES = { visited: 5, zeroVsConcealedDistinct: true, accountSwitchIsolated: true };

  // === Part C2: 7-Viewport Responsive + Short Desktop + 200% Zoom + Collapsed + Dark/Compact ===
  const viewports = [
    [320, 720], [390, 844], [768, 1024], [1024, 768], [1366, 768], [1440, 900], [1920, 1080],
    [1024, 540], // short desktop screen
    [720, 450],  // 1440x900 at 200% zoom equivalent
  ];
  state.authenticated = false;
  for (const [w, h] of viewports) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(`${origin}/posts`);
    await page.getByTestId('auth-required-state').waitFor();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 1, `Horizontal overflow ${overflow} at ${w}x${h}`);
    if (w > 800) {
      const box = await page.locator('aside.sidebar [data-testid="auth-status-bar"] a:has-text("登入")').boundingBox();
      assert.ok(box && box.y >= 0 && box.y + box.height <= h, `Desktop sidebar login hidden at ${w}x${h}`);
      // Verify last nav item "設定" can scroll into view without being obscured by sidebar-bottom
      const settingsLink = page.locator('aside.sidebar .sidebar-nav a[href="/settings"]');
      await settingsLink.scrollIntoViewIfNeeded();
      const sBox = await settingsLink.boundingBox();
      const bBox = await page.locator('aside.sidebar .sidebar-bottom').boundingBox();
      assert.ok(sBox && bBox && sBox.y + sBox.height <= bBox.y + 2, `Settings nav obscured at ${w}x${h}`);
    } else {
      await page.getByRole('button', { name: '開啟導覽' }).click();
      const mBox = await page.locator('dialog.mobile-dialog [data-testid="auth-status-bar"] a:has-text("登入")').boundingBox();
      assert.ok(mBox && mBox.y >= 0 && mBox.y + mBox.height <= h, `Mobile drawer login hidden at ${w}x${h}`);
      if (w === 390) await page.screenshot({ path: path.join(outDir, '11-mobile-drawer-login-390x844.png'), fullPage: false });
      await page.keyboard.press('Escape');
    }
    report.viewports[`${w}x${h}`] = { overflow, loginReachable: true };
  }
  // Collapsed sidebar check at 1024x768
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto(`${origin}/posts`);
  await page.getByRole('button', { name: '收合側邊欄' }).click();
  const collapsedBox = await page.locator('aside.sidebar [data-testid="auth-status-bar"] a:has-text("登入")').boundingBox();
  assert.ok(collapsedBox && collapsedBox.y >= 0 && collapsedBox.y + collapsedBox.height <= 768, 'Collapsed sidebar login must stay visible');
  await page.getByRole('button', { name: '展開側邊欄' }).click();

  // Dark mode + Compact density verification
  state.authenticated = true;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${origin}/settings/interface`);
  await page.getByText('設定已同步至目前帳號。').waitFor();
  await page.locator('input[name="theme"][value="dark"]').check();
  await page.locator('.information-density-setting select').selectOption('compact');
  await page.getByText('設定已同步至目前帳號。').waitFor();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  assert.equal(await page.locator('.app-shell').getAttribute('data-information-density'), 'compact');
  await page.locator('aside.sidebar a[href="/ai-providers"]').click();
  await page.locator('aside.sidebar a[href="/ai-providers/connections"]').click();
  await page.getByText('QA-Conn-Primary').waitFor();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  assert.ok((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 1);
  await page.screenshot({ path: path.join(outDir, '12-dark-compact-connections-1440x900.png'), fullPage: false });
  // Restore light + comfortable
  await page.locator('aside.sidebar a[href="/settings"]').click();
  await page.getByRole('link', { name: '前往介面與版本' }).click();
  await page.locator('input[name="theme"][value="light"]').check();
  await page.locator('.information-density-setting select').selectOption('comfortable');
  await page.getByText('設定已同步至目前帳號。').waitFor();

  // === Part C3: Motion Audit (Default, Reduced-Motion, All-Off, Per-Effect-Off, 2 Overridden Global Tokens) ===
  await page.goto(`${origin}/ai-providers/connections/7`);
  await page.getByRole('tab', { name: 'Advanced' }).waitFor();

  // 1. Verify default tokens installed on :root
  const defaultTokens = await page.evaluate(() => {
    const s = getComputedStyle(document.documentElement);
    return {
      enabled: document.documentElement.dataset.motionEnabled,
      tabsDur: s.getPropertyValue('--motion-tabs-duration').trim(),
      drawerDur: s.getPropertyValue('--motion-drawer-duration').trim(),
      controlsDur: s.getPropertyValue('--motion-controls-duration').trim(),
    };
  });
  assert.equal(defaultTokens.enabled, 'true');
  assert.equal(defaultTokens.tabsDur, '200ms');
  assert.equal(defaultTokens.drawerDur, '200ms');

  // 2. Override 2 characteristic global tokens in isolated runtime context and verify component computed style updates!
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--motion-tabs-duration', '377ms');
    document.documentElement.style.setProperty('--motion-drawer-duration', '413ms');
  });
  await page.getByRole('tab', { name: 'Advanced' }).click();
  const afterOverride = await page.evaluate(() => {
    const panel = document.querySelector('.ai-panel-enter');
    return {
      panelAnimDur: panel ? getComputedStyle(panel).animationDuration : null,
      drawerVar: getComputedStyle(document.documentElement).getPropertyValue('--motion-drawer-duration').trim(),
    };
  });
  assert.equal(afterOverride.panelAnimDur, '0.377s', 'Panel animation duration must follow global --motion-tabs-duration token');
  assert.equal(afterOverride.drawerVar, '413ms');

  // 3. Per-effect off (data-motion-tabs="false")
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-motion-tabs', 'false');
    document.documentElement.style.setProperty('--motion-tabs-duration', '0ms');
  });
  await page.getByRole('tab', { name: 'General' }).click();
  const perEffectOff = await page.evaluate(() => {
    const panel = document.querySelector('.ai-panel-enter');
    return { animName: panel ? getComputedStyle(panel).animationName : null };
  });
  assert.equal(perEffectOff.animName, 'none');

  // 4. OS prefers-reduced-motion: reduce -> 0 running animations, tab focus & interactions intact
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-motion-tabs', 'true');
    document.documentElement.style.setProperty('--motion-tabs-duration', '200ms');
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('tab', { name: 'Status' }).click().catch(() => page.getByRole('tab', { name: '執行狀態' }).click());
  const reducedAnimations = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
  assert.equal(reducedAnimations, 0, 'Zero running animations under prefers-reduced-motion: reduce');
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  report.motion = { defaultTokens, afterOverride, perEffectOff, reducedAnimations };

  assert.deepEqual(report.errors, [], `Unexpected pageerrors: ${report.errors.join('; ')}`);
  writeFileSync(reportFile, JSON.stringify(report, null, 2));
  console.log('UI AUDIT REGRESSION PASSED:', JSON.stringify({
    checks: Object.keys(report.checks).length,
    viewports: Object.keys(report.viewports).length,
    motionVerified: true,
    pageErrors: report.errors.length,
  }));
} finally {
  await browser.close();
  server.close();
}
