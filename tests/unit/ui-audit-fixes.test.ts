import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseRoute } from '../../src/app/route.ts';
import { AppError } from '../../src/core/errors.ts';
import { validateConfig } from '../../src/shared/config-editor/validator.ts';
import {
  classifyProviderError,
  defaultSettingsForKind,
  emptySecretIntent,
  validateProfileBindings,
  type ModelCapabilitySnapshot,
  type StagedSaveState,
} from '../../src/features/ai-providers/types.ts';
import { runNewResourceStages } from '../../src/features/ai-providers/workflow.ts';
import { RuntimeMonitor, runtimeBlockers } from '../../src/features/ai-providers/runtime-monitor.ts';
import { createLiveSystemAPI } from '../../src/features/system/live.ts';
import type { CoreRegistryAPI, CoreResource, CoreRuntimeStatus } from '../../src/features/core-registry/index.ts';
import type { CredentialsAPI } from '../../src/infrastructure/http/credentials.ts';

function mockResource(overrides: Partial<CoreResource> = {}): CoreResource {
  return {
    id: 50,
    kind: 'connection',
    name: 'QA-Conn',
    state: 'draft',
    generation: 0,
    activeRevisionId: null,
    credentialRef: 'security:conn_50_test',
    archivedAt: null,
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

describe('AI-001 / AI-002: Profile contract, workflow_version, and model validation', () => {
  it('uses Core-accepted analysis default and supports search preset route', () => {
    assert.deepEqual(defaultSettingsForKind('profile'), {
      schema_version: 1,
      workflow_contract: 'analysis',
      workflow_version: 1,
    });
    assert.deepEqual(defaultSettingsForKind('profile', { workflowContract: 'search' }), {
      schema_version: 1,
      workflow_contract: 'search',
      workflow_version: 1,
    });
    assert.deepEqual(parseRoute('/ai-providers/profiles/new?contract=search'), {
      page: 'ai-providers',
      view: 'new',
      section: 'profiles',
      tab: 'general',
      initialContract: 'search',
    });
  });

  it('rejects legacy vision_analysis, workflow_version != 1, and workflow_version without contract', () => {
    const legacy = validateConfig('profile', { schema_version: 1, workflow_contract: 'vision_analysis', workflow_version: 1 });
    assert.ok(legacy.some(d => d.path === '/workflow_contract'));

    const ver2 = validateConfig('profile', { schema_version: 1, workflow_contract: 'analysis', workflow_version: 2 });
    assert.ok(ver2.some(d => d.path === '/workflow_version'));

    const ver0 = validateConfig('profile', { schema_version: 1, workflow_contract: 'analysis', workflow_version: 0 });
    assert.ok(ver0.some(d => d.path === '/workflow_version'));

    const missingContract = validateConfig('profile', { schema_version: 1, workflow_version: 1 });
    assert.ok(missingContract.some(d => d.path === '/workflow_version'));

    assert.equal(validateConfig('profile', { schema_version: 1, workflow_contract: 'analysis', workflow_version: 1 }).length, 0);
    assert.equal(validateConfig('profile', { schema_version: 1, workflow_contract: 'search', workflow_version: 1 }).length, 0);
  });

  it('validates search_config bounds and model capability invariants', () => {
    const badSearch = validateConfig('profile', {
      schema_version: 1,
      workflow_contract: 'search',
      workflow_version: 1,
      search_config: {
        representation: 'bad_rep',
        query_modalities: ['audio'],
        rerank: { policy: 'required', default_candidate_limit: 500, default_return_limit: 20 },
      },
    });
    assert.ok(badSearch.some(d => d.path === '/search_config/representation'));
    assert.ok(badSearch.some(d => d.path.startsWith('/search_config/query_modalities')));
    assert.ok(badSearch.some(d => d.path === '/search_config/rerank/default_candidate_limit'));

    const badModel = validateConfig('model', {
      model_code: 'gpt-test',
      capabilities: ['vision'],
      modalities: ['image'],
      embedding_dimensions: 768,
      context_window: 1000,
      max_output_tokens: 2000,
    });
    assert.ok(badModel.some(d => d.path === '/embedding_dimensions'));
    assert.ok(badModel.some(d => d.path === '/max_output_tokens'));
  });

  it('validates profile bindings across roles, capabilities, duplicates, and rerank policy', () => {
    const snapshots = new Map<number, ModelCapabilitySnapshot>([
      [101, { capabilities: ['vision', 'chat'], modalities: ['text', 'image'], maxOutputTokens: 4096, contextWindow: 128000 }],
      [102, { capabilities: ['embeddings'], modalities: ['text'], maxOutputTokens: null, contextWindow: 8192 }],
      [103, { capabilities: ['rerank'], modalities: ['text'], maxOutputTokens: null, contextWindow: 8192 }],
    ]);

    // Valid analysis binding
    assert.equal(validateProfileBindings(
      { workflow_contract: 'analysis', workflow_version: 1 },
      [{ role: 'vision', model_revision_id: '101', priority: 1, required: true, overrides: {} }],
      snapshots,
    ).length, 0);

    // Role incompatible with search contract + missing required + missing rerank binding
    const searchErrs = validateProfileBindings(
      { workflow_contract: 'search', workflow_version: 1, search_config: { rerank: { policy: 'required' } } },
      [{ role: 'vision', model_revision_id: '101', priority: 1, required: false, overrides: {} }],
      snapshots,
    );
    assert.ok(searchErrs.some(e => e.includes('不支援角色')));
    assert.ok(searchErrs.some(e => e.includes('required')));
    assert.ok(searchErrs.some(e => e.includes('rerank')));

    // Wrong capability + duplicate role/priority + duplicate model
    const dupErrs = validateProfileBindings(
      { workflow_contract: 'search', workflow_version: 1 },
      [
        { role: 'embedding', model_revision_id: '101', priority: 1, required: true, overrides: {} },
        { role: 'embedding', model_revision_id: '101', priority: 1, required: true, overrides: {} },
      ],
      snapshots,
    );
    assert.ok(dupErrs.some(e => e.includes('embeddings')));
    assert.ok(dupErrs.some(e => e.includes('優先順序')));
    assert.ok(dupErrs.some(e => e.includes('重複綁定')));

    // Valid search with rerank
    assert.equal(validateProfileBindings(
      { workflow_contract: 'search', workflow_version: 1, search_config: { rerank: { policy: 'optional' } } },
      [
        { role: 'embedding', model_revision_id: '102', priority: 1, required: true, overrides: {} },
        { role: 'rerank', model_revision_id: '103', priority: 1, required: false, overrides: {} },
      ],
      snapshots,
    ).length, 0);
  });
});

describe('AI-003 / AI-008: Error matrix classification and staged create recovery', () => {
  it('distinguishes 401, 403 policy/permission/step-up, 409, 422, 429, 502/503, timeout, and offline', () => {
    const e401 = classifyProviderError(new AppError('unauthenticated', 'Session expired', false, null, null, 401), 'create');
    assert.equal(e401.category, 'unauthenticated');
    assert.equal(e401.needsLogin, true);

    const e403Policy = classifyProviderError(
      { status: 403, code: 'credential_policy_denied', message: 'denied' },
      'upload',
    );
    assert.equal(e403Policy.category, 'policy_denied');
    assert.equal(e403Policy.backendCode, 'credential_policy_denied');
    assert.equal(e403Policy.needsLogin, false);
    assert.match(e403Policy.message, /憑證服務拒絕寫入/);

    const e403Perm = classifyProviderError(
      new AppError('forbidden', 'Forbidden', false, 'resource_permission_denied', null, 403),
      'create',
    );
    assert.equal(e403Perm.category, 'forbidden');
    assert.equal(e403Perm.backendCode, 'resource_permission_denied');
    assert.equal(e403Perm.needsLogin, false);

    const e403StepUp = classifyProviderError(
      { status: 403, code: 'step_up_required', message: 'step up' },
      'upload',
    );
    assert.equal(e403StepUp.category, 'step_up_required');
    assert.equal(e403StepUp.needsLogin, true);

    const e409 = classifyProviderError(new AppError('conflict', 'Conflict', false, null, null, 409), 'create');
    assert.equal(e409.category, 'conflict');

    const e422 = classifyProviderError(
      new AppError('validation', 'Invalid profile', false, 'invalid_profile_settings', null, 422),
      'create',
    );
    assert.equal(e422.category, 'validation');

    const e429 = classifyProviderError(new AppError('rate_limited', 'Too many', true, null, null, 429), 'create');
    assert.equal(e429.category, 'rate_limited');

    const e503 = classifyProviderError(new AppError('unavailable', 'Upstream down', true, null, null, 503), 'create');
    assert.equal(e503.uncertain, true);

    const eTimeout = classifyProviderError(new AppError('timeout', 'Timed out', true), 'create');
    assert.equal(eTimeout.uncertain, true);

    const eOffline = classifyProviderError(new AppError('offline', 'Network lost', true), 'upload');
    assert.equal(eOffline.uncertain, true);
  });

  it('never silently drops 422/401/timeout create failures and never duplicates create or confirmed upload on retry', async () => {
    const baseApi = (overrides: Partial<CoreRegistryAPI>): CoreRegistryAPI => ({
      getCapabilities: async () => ({ version: '1', authenticationConfigured: true, resourceRegistry: true, registrySnapshots: true, serviceDelegation: true, ingestion: false }),
      getReadiness: async () => ({ ready: true }),
      listResources: async () => ({ items: [], next: null }),
      getResource: async () => mockResource(),
      createResource: async () => ({ ...mockResource(), draftRevisionId: 200 }),
      renameResource: async () => mockResource(),
      listRevisions: async () => ({ items: [], next: null }),
      getRevision: async () => { throw new Error('unused'); },
      resolveActive: async () => { throw new Error('unused'); },
      createRevision: async () => ({
        ...mockResource({ generation: 1 }),
        draftRevisionId: 201,
      }),
      activateRevision: async () => mockResource({ state: 'active', activeRevisionId: 201, generation: 1 }),
      archiveResource: async () => mockResource({ state: 'archived' }),
      getPermissions: async () => ({ resourceId: 50, ownerId: 1, ownerName: 'QA', generation: 0, items: [], next: null }),
      getEffectivePermissions: async () => ({ resourceId: 50, userId: 1, active: true, isOwner: true, effectivePermissions: [], provenance: {}, dependencies: [] }),
      patchPermissions: async () => mockResource(),
      searchPrincipals: async () => [],
      ...overrides,
    });

    const noop = () => {};

    // 1. 422 create error -> create-failed (never idle)
    const r422 = await runNewResourceStages({
      api: baseApi({ createResource: async () => { throw new AppError('validation', 'Bad contract', false, 'invalid_profile_settings', null, 422); } }),
      credentials: null,
      kind: 'profile',
      name: 'P',
      settings: { workflow_contract: 'analysis', workflow_version: 1 },
      dependencyId: null,
      bindings: [],
      secretIntent: emptySecretIntent(),
      existingStaged: { stage: 'idle' },
      onStageChange: noop,
      onClearSecrets: noop,
    });
    assert.equal(r422.ok, false);
    if (!r422.ok) {
      assert.equal(r422.state.stage, 'create-failed');
      if (r422.state.stage === 'create-failed') assert.equal(r422.state.classified.category, 'validation');
    }

    // 2. Timeout create error -> create-uncertain (never auto-retried)
    const rTimeout = await runNewResourceStages({
      api: baseApi({ createResource: async () => { throw new AppError('timeout', 'Timed out', true); } }),
      credentials: null,
      kind: 'profile',
      name: 'P',
      settings: { workflow_contract: 'analysis', workflow_version: 1 },
      dependencyId: null,
      bindings: [],
      secretIntent: emptySecretIntent(),
      existingStaged: { stage: 'idle' },
      onStageChange: noop,
      onClearSecrets: noop,
    });
    assert.equal(rTimeout.ok, false);
    if (!rTimeout.ok) assert.equal(rTimeout.state.stage, 'create-uncertain');

    // 3. 201 create -> 403 credential_policy_denied -> retry upload succeeds -> finalize 503 -> retry finalize succeeds
    let createCalls = 0;
    let uploadCalls = 0;
    let clearedCount = 0;
    let failUpload = true;
    const creds: CredentialsAPI = {
      upload: async () => {
        uploadCalls++;
        if (failUpload) throw { status: 403, code: 'credential_policy_denied', message: 'denied' };
        return { credentialRef: 'security:conn_50_test', credentialVersion: 1, hasApiKey: true, hasCustomCa: false, hasClientMtls: false };
      },
      getMetadata: async () => { throw new Error('unused'); },
      revoke: async () => {},
    };
    let failFinalize = true;
    const api3 = baseApi({
      createResource: async () => { createCalls++; return { ...mockResource(), draftRevisionId: 200 }; },
      createRevision: async () => {
        if (failFinalize) throw new AppError('unavailable', '503 temp', true, null, null, 503);
        return { ...mockResource({ generation: 1 }), draftRevisionId: 201 };
      },
    });
    const secret = { ...emptySecretIntent(), apiKey: 'sk-synth-1' };
    let staged: StagedSaveState = { stage: 'idle' };

    const step1 = await runNewResourceStages({
      api: api3,
      credentials: creds,
      kind: 'connection',
      name: 'QA-Conn',
      settings: { endpoint: 'https://api.example.com/v1', protocol: 'https-json' },
      dependencyId: null,
      bindings: [],
      secretIntent: secret,
      existingStaged: staged,
      onStageChange: s => { staged = s; },
      onClearSecrets: () => { clearedCount++; },
    });
    assert.equal(step1.ok, false);
    if (!step1.ok) {
      assert.equal(step1.state.stage, 'partial-created');
      if (step1.state.stage === 'partial-created') assert.equal(step1.state.secretCleared, true);
    }
    assert.equal(clearedCount, 1);
    assert.equal(createCalls, 1);
    assert.equal(uploadCalls, 1);

    // Retry upload succeeds, finalize fails 503 -> upload-confirmed-pending-finalize (uncertain)
    failUpload = false;
    const step2 = await runNewResourceStages({
      api: api3,
      credentials: creds,
      kind: 'connection',
      name: 'QA-Conn',
      settings: { endpoint: 'https://api.example.com/v1', protocol: 'https-json' },
      dependencyId: null,
      bindings: [],
      secretIntent: secret,
      existingStaged: staged,
      onStageChange: s => { staged = s; },
      onClearSecrets: () => { clearedCount++; },
    });
    assert.equal(step2.ok, false);
    if (!step2.ok) {
      assert.equal(step2.state.stage, 'upload-confirmed-pending-finalize');
      assert.equal(step2.state.uncertain, true);
    }
    assert.equal(createCalls, 1, 'Must not re-create resource on retry');
    assert.equal(uploadCalls, 2);

    // 503 unknown outcome MUST NOT allow a second finalize write before reconciliation.
    const step3Blocked = await runNewResourceStages({
      api: api3,
      credentials: creds,
      kind: 'connection',
      name: 'QA-Conn',
      settings: { endpoint: 'https://api.example.com/v1', protocol: 'https-json' },
      dependencyId: null,
      bindings: [],
      secretIntent: emptySecretIntent(),
      existingStaged: staged,
      onStageChange: s => { staged = s; },
      onClearSecrets: () => { clearedCount++; },
    });
    assert.equal(step3Blocked.ok, false);
    assert.equal(createCalls, 1, 'Must still be exactly 1 create');
    assert.equal(uploadCalls, 2, 'Must not re-upload confirmed secret');

    // After reconciliation confirms the revision was NOT written (uncertain=false), retry succeeds!
    failFinalize = false;
    const step2State: StagedSaveState = step2.ok ? staged : step2.state;
    const reconciledStaged: StagedSaveState = step2State.stage === 'upload-confirmed-pending-finalize'
      ? { ...step2State, uncertain: false }
      : step2State;
    const step4 = await runNewResourceStages({
      api: api3,
      credentials: creds,
      kind: 'connection',
      name: 'QA-Conn',
      settings: { endpoint: 'https://api.example.com/v1', protocol: 'https-json' },
      dependencyId: null,
      bindings: [],
      secretIntent: emptySecretIntent(),
      existingStaged: reconciledStaged,
      onStageChange: s => { staged = s; },
      onClearSecrets: () => { clearedCount++; },
    });
    assert.equal(step4.ok, true);
    if (step4.ok) assert.equal(step4.resource.id, 50);
    assert.equal(createCalls, 1, 'Must still be exactly 1 create');
    assert.equal(uploadCalls, 2, 'Must not re-upload confirmed secret');
  });
});

describe('AI-005 / AI-006: Strategy runtime guard and explicit runtime blockers', () => {
  it('skips runtime-status queries for strategy while preserving 403 errors for supported kinds', async () => {
    const calls: string[] = [];
    const monitor = new RuntimeMonitor(async (id, revision) => {
      calls.push(`${id}:${revision}`);
      throw new AppError('forbidden', 'Denied', false, null, null, 403);
    });
    monitor.setVisible(true);
    const unsubStrategy = monitor.watch({ kind: 'strategy', id: 6, revision: 1 }, () => {});
    const unsubConn = monitor.watch({ kind: 'connection', id: 7, revision: 1 }, () => {});
    await new Promise(r => setTimeout(r, 40));

    assert.deepEqual(calls, ['7:1'], 'Strategy must never trigger runtime-status fetch');
    const connSnap = monitor.snapshot({ kind: 'connection', id: 7, revision: 1 });
    assert.equal(connSnap.error?.code, 'forbidden');
    assert.match(connSnap.error?.message ?? '', /Denied/);
    unsubStrategy();
    unsubConn();
    monitor.setVisible(false);
  });

  it('lists concrete blockers instead of vague partial unknown text', () => {
    const summary: CoreRuntimeStatus = {
      kind: 'connection',
      resourceId: 7,
      revisionId: 11,
      checkedAt: '2027-01-01T00:00:00Z',
      connectionCount: 1,
      registry: 'valid',
      adapter: 'unsupported',
      destination: 'blocked',
      credential: 'unavailable',
      budget: 'no_paid_capacity',
      transportProbe: 'not_probed',
      observation: { state: 'unavailable', observedAt: null, httpStatus: null },
    };
    const blockers = runtimeBlockers(summary);
    assert.ok(blockers.includes('設定或政策不相容'));
    assert.ok(blockers.includes('端點政策阻擋'));
    assert.ok(blockers.includes('無法確認憑證版本'));
    assert.ok(blockers.includes('無剩餘付費額度'));
    assert.ok(blockers.includes('無法讀取近期推論紀錄'));
  });
});

describe('AUTH-001: Unauthenticated live health probe gating', () => {
  it('skips protected endpoints before login and stays online when public peers are healthy', async () => {
    const calls: string[] = [];
    let authed = false;
    const http = {
      async get(path: string) {
        calls.push(path);
        if (path === '/v1/frontend/readiness') {
          return {
            security: { state: 'online', reason: 'security_ready', configured: true },
            core: { state: 'online', reason: 'core_ready', capabilities: { resource_registry: true, registry_snapshots: true, service_delegation: true, ingestion: false } },
            backend: { state: 'online', reason: 'backend_ready', audience_configured: true },
          };
        }
        if (path === '/health/live') return { status: 'ok' };
        if (path === '/health/ready') return { status: 'ready', failing: [] };
        if (path === '/core/v1/readiness') return { ingestion: false, ingestion_enabled: false };
        if (path === '/v1/frontend/diagnostics') return { backend_endpoint: 'http://127.0.0.1:46273' };
        if (!authed) throw new AppError('unauthenticated', '401', false, null, null, 401);
        if (path === '/core/v1/posts') return { items: [] };
        if (path === '/v1/system/health') return { status: 'ok', generated_at: '2027-01-01T00:00:00Z', roles: [
          { role: 'api', status: 'ok', ready_instances: 1, instances: [] },
          { role: 'coordinator', status: 'ok', ready_instances: 1, instances: [] },
          { role: 'outbox', status: 'ok', ready_instances: 1, instances: [] },
        ] };
        if (path === '/v1/system/ai') return { enabled: false, plans: [], capabilities: [] };
        if (path === '/v1/system/messaging') return { generated_at: '2027-01-01T00:00:00Z', backends: [] };
        throw new Error(`Unexpected path: ${path}`);
      },
    };
    const api = createLiveSystemAPI(http as never, 1000, {
      coreConfigured: true,
      bffAuth: true,
      isAuthenticated: () => authed,
    });

    const unauthHealth = await api.readHealth();
    assert.equal(unauthHealth.state, 'online');
    assert.ok(!calls.includes('/core/v1/posts'));
    assert.ok(!calls.includes('/v1/system/health'));
    assert.ok(!calls.includes('/v1/system/ai'));
    assert.ok(!calls.includes('/v1/system/messaging'));
    assert.equal(unauthHealth.services.find(s => s.id === 'booru')?.reason, 'login_required');
    assert.equal(unauthHealth.services.find(s => s.id === 'workers')?.reason, 'login_required');

    authed = true;
    calls.length = 0;
    const authHealth = await api.readHealth();
    assert.equal(authHealth.state, 'online');
    assert.ok(calls.includes('/core/v1/posts'));
    assert.ok(calls.includes('/v1/system/health'));
    assert.ok(calls.includes('/v1/system/ai'));
    assert.ok(calls.includes('/v1/system/messaging'));
  });
});
