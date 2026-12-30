import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseRoute, routePresentation } from '../../src/app/route.ts';
import { isAppPath } from '../../scripts/http-policy.ts';
import { createDraftState, switchEditorMode, updateRawText } from '../../src/shared/config-editor/state.ts';
import { validateConfig } from '../../src/shared/config-editor/validator.ts';
import { AppError } from '../../src/core/errors.ts';
import { emptySecretIntent, errorStatus } from '../../src/features/ai-providers/types.ts';
import { activationTarget, saveExistingRevision, runNewResourceStages, validateSavePreconditions } from '../../src/features/ai-providers/workflow.ts';
import { createCredentialsAPI } from '../../src/infrastructure/http/credentials.ts';
import { createLiveCoreRegistryAPI, type CoreRegistryAPI, type CoreResource } from '../../src/features/core-registry/index.ts';

function fakeResource(overrides: Partial<CoreResource> = {}): CoreResource {
  return {
    id: 10,
    kind: 'connection',
    name: 'OpenAI',
    state: 'draft',
    generation: 0,
    activeRevisionId: null,
    credentialRef: 'security:conn_10_abc',
    archivedAt: null,
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

describe('AI Providers subroutes and SPA allowlist', () => {
  it('parses overview, typed lists, new, and detail routes with query validation', () => {
    assert.deepEqual(parseRoute('/ai-providers'), { page: 'ai-providers', view: 'overview' });
    assert.deepEqual(parseRoute('/ai-providers/connections?q=open&state=active'), {
      page: 'ai-providers',
      view: 'list',
      section: 'connections',
      q: 'open',
      state: 'active',
    });
    assert.deepEqual(parseRoute('/ai-providers/connections/new'), {
      page: 'ai-providers',
      view: 'new',
      section: 'connections',
      tab: 'general',
    });
    assert.deepEqual(parseRoute('/ai-providers/models/new?tab=advanced'), {
      page: 'ai-providers',
      view: 'new',
      section: 'models',
      tab: 'advanced',
    });
    assert.deepEqual(parseRoute('/ai-providers/profiles/42?tab=permissions'), {
      page: 'ai-providers',
      view: 'detail',
      section: 'profiles',
      id: 42,
      tab: 'permissions',
    });
    assert.deepEqual(parseRoute('/ai-providers/unknown'), { page: 'not-found' });
    assert.deepEqual(parseRoute('/ai-providers/connections/0'), { page: 'not-found' });
    assert.deepEqual(parseRoute('/ai-providers/connections/abc'), { page: 'not-found' });
    assert.deepEqual(parseRoute('/ai-providers/connections/42/extra'), { page: 'not-found' });
  });

  it('keeps routePresentation identity stable across AI Providers tabs and subviews', () => {
    const shared = '/ai-providers';
    for (const path of [
      '/ai-providers',
      '/ai-providers/profiles',
      '/ai-providers/connections',
      '/ai-providers/models',
      '/ai-providers/strategies',
      '/ai-providers/connections/new',
      '/ai-providers/connections/42',
      '/ai-providers/connections/42?tab=general',
      '/ai-providers/connections/42?tab=permissions',
    ]) {
      assert.equal(routePresentation(path).identity, shared, path);
    }
    assert.equal(routePresentation('/ai-providers/connections/new').variant, 'monogram');
    assert.equal(routePresentation('/ai-providers/connections/42').variant, 'monogram');
    assert.equal(routePresentation('/ai-providers/connections').variant, 'relay');
  });

  it('allows AI Providers subroutes in gateway isAppPath allowlist', () => {
    assert.equal(isAppPath('/ai-providers'), true);
    assert.equal(isAppPath('/ai-providers/connections'), true);
    assert.equal(isAppPath('/ai-providers/connections/new'), true);
    assert.equal(isAppPath('/ai-providers/models/123'), true);
    assert.equal(isAppPath('/ai-providers/profiles/45'), true);
    assert.equal(isAppPath('/ai-providers/strategies/7'), true);
    assert.equal(isAppPath('/ai-providers/bad-section'), false);
    assert.equal(isAppPath('/ai-providers/connections/abc'), false);
    assert.equal(isAppPath('/ai-providers/connections/1/extra'), false);
  });
});

describe('ConfigEditor pending credential_ref and protocol consistency', () => {
  it('allows omitted credential_ref only when allowPendingCredentialRef is true', () => {
    const settings = { protocol: 'https-json', endpoint: 'https://api.example.com/v1' };
    assert.ok(validateConfig('connection', settings).some(d => d.code === 'required' && d.path === '/credential_ref'));
    assert.equal(validateConfig('connection', settings, { allowPendingCredentialRef: true }).length, 0);
  });

  it('rejects protocol/endpoint scheme mismatch and preserves diagnostics in YAML mode', () => {
    const bad = { protocol: 'https-json', endpoint: 'http://api.example.com/v1' };
    assert.ok(validateConfig('connection', bad, { allowPendingCredentialRef: true }).some(d => d.code === 'protocol_mismatch'));
    const draft = createDraftState('connection', { protocol: 'https-json', endpoint: 'https://api.example.com/v1' }, { allowPendingCredentialRef: true });
    const yaml = switchEditorMode(draft, 'yaml');
    assert.equal(yaml.blockedReason, null);
    const updated = updateRawText(yaml.state, 'protocol: https-json\nendpoint: http://bad.example.com/v1\n');
    assert.ok(updated.diagnostics.some(d => d.code === 'protocol_mismatch'));
  });
});

describe('AI Providers save preconditions and staged create workflow', () => {
  it('blocks partial mTLS, HTTP with credentials, and unconfirmed whole-bundle replacement', () => {
    assert.ok(validateSavePreconditions({
      isNew: true,
      resource: null,
      nameDraft: 'Conn',
      canonical: { protocol: 'https-json', endpoint: 'https://api.example.com/v1' },
      secretIntent: { ...emptySecretIntent(), clientCertPem: 'CERT', clientCertName: 'c.pem' },
      hasExistingCredential: false,
      dirtyConfig: true,
      staged: { stage: 'idle' },
      dependencyId: null,
      bindings: [],
    }));
    assert.ok(validateSavePreconditions({
      isNew: true,
      resource: null,
      nameDraft: 'Conn',
      canonical: { protocol: 'http-json', endpoint: 'http://127.0.0.1:8080/v1' },
      secretIntent: { ...emptySecretIntent(), apiKey: 'sk-test' },
      hasExistingCredential: false,
      dirtyConfig: true,
      staged: { stage: 'idle' },
      dependencyId: null,
      bindings: [],
    }));
    assert.ok(validateSavePreconditions({
      isNew: false,
      resource: fakeResource(),
      nameDraft: 'Conn',
      canonical: { protocol: 'https-json', endpoint: 'https://api.example.com/v1', credential_ref: 'security:conn_10_abc', credential_version: 1 },
      secretIntent: { ...emptySecretIntent(), apiKey: 'sk-new', confirmReplaceBundle: false },
      hasExistingCredential: true,
      dirtyConfig: false,
      staged: { stage: 'idle' },
      dependencyId: null,
      bindings: [],
    }));
    assert.equal(validateSavePreconditions({
      isNew: false,
      resource: fakeResource(),
      nameDraft: 'Conn',
      canonical: { protocol: 'https-json', endpoint: 'https://api.example.com/v1', credential_ref: 'security:conn_10_abc', credential_version: 1 },
      secretIntent: { ...emptySecretIntent(), apiKey: 'sk-new', confirmReplaceBundle: true },
      hasExistingCredential: true,
      dirtyConfig: false,
      staged: { stage: 'idle' },
      dependencyId: null,
      bindings: [],
    }), null);
  });

  it('executes 3-stage create and resumes at upload without duplicating createResource', async () => {
    let createCalls = 0;
    let uploadCalls = 0;
    let reviseCalls = 0;
    let cleared = 0;
    let failUploadOnce = true;

    const api = {
      async createResource() {
        createCalls++;
        return { ...fakeResource({ id: 77, credentialRef: 'security:conn_77_owned', generation: 0 }), draftRevisionId: 101 };
      },
      async createRevision(_id: number, input: { generation: number; settings: Record<string, unknown> }) {
        reviseCalls++;
        assert.equal(input.settings.credential_ref, 'security:conn_77_owned');
        assert.equal(input.settings.credential_version, 2);
        return { ...fakeResource({ id: 77, credentialRef: 'security:conn_77_owned', generation: 1 }), draftRevisionId: 102 };
      },
    } as unknown as CoreRegistryAPI;

    const credentials = {
      async upload(input: { name: string; resourceId: number }) {
        uploadCalls++;
        assert.equal(input.name, 'conn_77_owned');
        assert.equal(input.resourceId, 77);
        if (failUploadOnce) {
          failUploadOnce = false;
          throw Object.assign(new Error('bad pem'), { status: 422 });
        }
        return { credentialRef: 'security:conn_77_owned', credentialVersion: 2, hasApiKey: true, hasCustomCa: false, hasClientMtls: false };
      },
      async getMetadata() { return null; },
      async revoke() {},
    };

    const first = await runNewResourceStages({
      api,
      credentials,
      kind: 'connection',
      name: 'Synth',
      settings: { protocol: 'https-json', endpoint: 'https://api.example.com/v1' },
      dependencyId: null,
      bindings: [],
      secretIntent: { ...emptySecretIntent(), apiKey: 'sk-synthetic' },
      existingStaged: { stage: 'idle' },
      onStageChange: () => {},
      onClearSecrets: () => { cleared++; },
    });
    assert.equal(first.ok, false);
    if (!first.ok) {
      assert.equal(first.state.stage, 'partial-created');
    }
    assert.equal(createCalls, 1);
    assert.equal(uploadCalls, 1);
    assert.equal(reviseCalls, 0);

    const retry = await runNewResourceStages({
      api,
      credentials,
      kind: 'connection',
      name: 'Synth',
      settings: { protocol: 'https-json', endpoint: 'https://api.example.com/v1' },
      dependencyId: null,
      bindings: [],
      secretIntent: { ...emptySecretIntent(), apiKey: 'sk-synthetic' },
      existingStaged: first.ok ? { stage: 'idle' } : first.state,
      onStageChange: () => {},
      onClearSecrets: () => { cleared++; },
    });
    assert.equal(retry.ok, true);
    assert.equal(createCalls, 1); // NEVER duplicated
    assert.equal(uploadCalls, 2);
    assert.equal(reviseCalls, 1);
    assert.equal(cleared, 1);
  });

  it('credentials.upload fails closed on missing or mismatched receipt', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({ credential_ref: 'security:wrong', credential_version: 1, has_api_key: true, has_custom_ca: false, has_client_mtls: false }), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;
    try {
      const api = createCredentialsAPI();
      await assert.rejects(() => api.upload({ name: 'expected_name', resourceId: 10, apiKey: 'sk-synth' }));
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe('existing resource revision and activation', () => {
  const current = fakeResource({ state: 'active', activeRevisionId: 91, generation: 4 });
  const saved = { ...current, generation: 5, draftRevisionId: 109 };
  const activated = { ...current, activeRevisionId: 109, generation: 6 };
  const changes = { settings: { enabled: false } };
  const unexpected = async (): Promise<never> => assert.fail('unexpected API call');

  it('targets only the loaded revision and recognizes shared HTTP client conflicts', () => {
    assert.equal(activationTarget(current, 91), null);
    assert.equal(activationTarget(current, null), null);
    assert.equal(activationTarget(current, 77), 77);
    assert.equal(activationTarget({ ...current, state: 'archived' }, 109), null);
    assert.equal(errorStatus(new AppError('conflict', 'changed')), 409);
    assert.equal(errorStatus(new AppError('forbidden', 'denied')), 403);
    assert.equal(errorStatus(new AppError('acceptance_unknown', 'unknown')), null);
  });

  it('draft-only save cannot activate and an inconsistent receipt blocks activation', async () => {
    const api = { async createRevision() { return saved; }, activateRevision: unexpected, getResource: unexpected };
    const draft = await saveExistingRevision(api, current, changes, false);
    assert.equal(draft.saved, saved);
    assert.equal(draft.activated, null);
    assert.equal(draft.activationError, null);
    for (const patch of [{ id: 11 }, { generation: 4 }, { draftRevisionId: 91 }, { activeRevisionId: 108 }]) {
      await assert.rejects(saveExistingRevision({ ...api, async createRevision() {
        return { ...saved, ...patch };
      } }, current, changes, true), { code: 'acceptance_unknown' });
    }
  });

  it('explicit apply consumes the new generation and the exact draft receipt', async () => {
    const calls: unknown[] = [];
    const result = await saveExistingRevision({
      async createRevision(id, body) { calls.push([id, body]); return saved; },
      async activateRevision(id, body) { calls.push([id, body]); return activated; },
      getResource: unexpected,
    }, current, changes, true);
    assert.deepEqual(calls, [[10, { ...changes, generation: 4 }], [10, { generation: 5, revision_id: 109 }]]);
    assert.equal(result.activated, activated);
  });

  it('a failed activation preserves its saved revision and does not repeat either write', async () => {
    for (const code of ['conflict', 'forbidden', 'acceptance_unknown'] as const) {
      let saves = 0, applies = 0, reads = 0;
      const result = await saveExistingRevision({
        async createRevision() { saves++; return saved; },
        async activateRevision() { applies++; throw new AppError(code, 'not confirmed'); },
        async getResource() { reads++; return { ...activated, activeRevisionId: 110 }; },
      }, current, changes, true);
      assert.equal(result.saved, saved);
      assert.equal(result.activated, null);
      assert.equal(result.activationError?.code, code);
      assert.deepEqual([saves, applies, reads], [1, 1, code === 'acceptance_unknown' ? 1 : 0]);
    }
  });

  it('refuses a different revision on editor reads and activation acknowledgements', async () => {
    const api = createLiveCoreRegistryAPI({
      async get() { return { id: 110, kind: 'connection', resource_id: 10, settings: {} }; },
      async post() { return { id: 10, name: 'Fixture', kind: 'connection', generation: 6, active_revision_id: 110 }; },
      patch: unexpected, delete: unexpected,
    });
    await assert.rejects(api.getRevision(10, 109, { view: 'editor' }));
    await assert.rejects(api.activateRevision(10, { generation: 5, revision_id: 109 }));
  });

  it('a lost activation response can be confirmed by one exact readback', async () => {
    const result = await saveExistingRevision({
      async createRevision() { return saved; },
      async activateRevision() { throw new AppError('timeout', 'timeout'); },
      async getResource(id) { assert.equal(id, 10); return activated; },
    }, current, changes, true);
    assert.equal(result.activated, activated);
    assert.equal(result.activationError, null);
  });
});
