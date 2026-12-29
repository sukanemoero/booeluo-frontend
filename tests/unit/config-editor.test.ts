import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseStrictJson } from '../../src/shared/config-editor/json-codec.ts';
import { parseStrictYaml } from '../../src/shared/config-editor/yaml-codec.ts';
import { validateConfig, redactForExport } from '../../src/shared/config-editor/validator.ts';
import { configFingerprint, createDraftState, switchEditorMode, updateRawText, updateCanonicalField, undoDraft, redoDraft, exportDraft } from '../../src/shared/config-editor/state.ts';

describe('UnifiedConfigEditor codecs and validator', () => {
  it('rejects duplicate JSON keys with line/column diagnostics', () => {
    const res = parseStrictJson('{\n  "a": 1,\n  "a": 2\n}');
    assert.equal(res.ok, false);
    assert.equal(res.diagnostics[0]?.code, 'duplicate_key');
    assert.equal(res.diagnostics[0]?.line, 3);
  });

  it('rejects duplicate YAML keys, merge keys, tabs, and unsafe tags', () => {
    assert.equal(parseStrictYaml('a: 1\na: 2\n').ok, false);
    assert.equal(parseStrictYaml('<<: *base\n').ok, false);
    assert.equal(parseStrictYaml('\ta: 1\n').ok, false);
    assert.equal(parseStrictYaml('a: !env SECRET\n').ok, false);
    assert.equal(parseStrictYaml('a: .inf\n').ok, false);
  });

  it('round-trips Normal -> JSON -> YAML -> Normal without losing fields', () => {
    let state = createDraftState('connection', {
      protocol: 'https-json',
      endpoint: 'https://api.example.com/v1',
      credential_ref: 'security:openai-main',
      read_timeout_seconds: 15,
    });
    const toJson = switchEditorMode(state, 'json');
    assert.equal(toJson.blockedReason, null);
    state = updateRawText(toJson.state, toJson.state.rawText.replace('15', '30'));
    assert.equal(state.canonical.read_timeout_seconds, 30);

    const toYaml = switchEditorMode(state, 'yaml');
    assert.equal(toYaml.blockedReason, null);
    assert.match(toYaml.state.rawText, /read_timeout_seconds: 30/);

    state = updateRawText(toYaml.state, toYaml.state.rawText.replace('30', '45'));
    assert.equal(state.canonical.read_timeout_seconds, 45);

    const backNormal = switchEditorMode(state, 'normal');
    assert.equal(backNormal.blockedReason, null);
    assert.equal(backNormal.state.canonical.read_timeout_seconds, 45);
  });

  it('blocks destructive mode switch when syntax is invalid', () => {
    const base = createDraftState('connection', {
      protocol: 'https-json',
      endpoint: 'https://api.example.com/v1',
      credential_ref: 'security:main',
    });
    const jsonState = switchEditorMode(base, 'json').state;
    const broken = updateRawText(jsonState, '{ broken');
    assert.equal(broken.parseValid, false);
    const attempt = switchEditorMode(broken, 'yaml');
    assert.ok(attempt.blockedReason);
    assert.equal(attempt.state.mode, 'json');
    assert.equal(attempt.state.rawText, '{ broken');
  });

  it('supports undo/redo across edits', () => {
    let state = createDraftState('connection', {
      protocol: 'https-json',
      endpoint: 'https://api.example.com/v1',
      credential_ref: 'security:main',
      read_timeout_seconds: 10,
    });
    state = switchEditorMode(state, 'json').state;
    state = updateRawText(state, state.rawText.replace('10', '25'));
    assert.equal(state.canonical.read_timeout_seconds, 25);
    state = undoDraft(state);
    assert.equal(state.canonical.read_timeout_seconds, 10);
    state = redoDraft(state);
    assert.equal(state.canonical.read_timeout_seconds, 25);
  });

  it('rejects raw secret keys and redacts credential/TLS refs on export', () => {
    const diags = validateConfig('connection', {
      protocol: 'https-json',
      endpoint: 'https://api.example.com/v1',
      credential_ref: 'security:main',
      api_key: 'sk-should-fail',
    });
    assert.ok(diags.some(d => d.code === 'forbidden_secret_field'));

    const exported = redactForExport({
      protocol: 'https-json',
      endpoint: 'https://api.example.com/v1',
      credential_ref: 'security:main',
      credential_version: 3,
      tls_ca_ref: 'security:ca',
      read_timeout_seconds: 20,
    });
    assert.equal('credential_ref' in exported, false);
    assert.equal('credential_version' in exported, false);
    assert.equal('tls_ca_ref' in exported, false);
    assert.equal(exported.read_timeout_seconds, 20);

    const state = createDraftState('connection', {
      protocol: 'https-json',
      endpoint: 'https://api.example.com/v1',
      credential_ref: 'security:main',
    });
    assert.equal(exportDraft(state, 'json').includes('credential_ref'), false);
  });
});

describe('Resource editor draft invariants', () => {
  it('does not lose invalid raw text through a canonical form edit', () => {
    const base = createDraftState('model', { model_code: 'demo', context_window: 8192 });
    for (const mode of ['json', 'yaml'] as const) {
      const broken = updateRawText(switchEditorMode(base, mode).state, mode === 'json' ? '{ broken' : 'model_code: !env SECRET');
      assert.equal(broken.parseValid, false);
      assert.strictEqual(updateCanonicalField(broken, 'context_window', 4096), broken);
      assert.equal(switchEditorMode(broken, 'normal').state.rawText, broken.rawText);
    }
  });
  it('detects nested-only edits and ignores object key order', () => {
    const a = { model_code: 'demo', default_params: { temperature: 0.2, top_p: 0.9 } };
    const b = { default_params: { top_p: 0.9, temperature: 0.2 }, model_code: 'demo' };
    assert.equal(configFingerprint(a), configFingerprint(b));
    assert.notEqual(configFingerprint(a), configFingerprint({ ...a, default_params: { ...a.default_params, temperature: 0.1 } }));
  });
  it('preserves numeric-looking strings like 1e3 losslessly when converting to YAML', () => {
    const state = createDraftState('model', { model_code: '1e3' });
    const result = switchEditorMode(state, 'yaml');
    assert.equal(result.blockedReason, null);
    assert.equal(result.state.mode, 'yaml');
    assert.equal(result.state.canonical.model_code, '1e3');
  });
});

describe('Integrated provider settings', () => {
  it('accepts tagged model codes and typed model routing and image pricing', () => {
    assert.deepEqual(validateConfig('model', {
      model_code: 'nvidia/demo:free',
      capabilities: ['rerank'],
      routing: { only: ['nvidia'], data_collection: 'deny' },
      pricing: { image_per_1m_usd: 0.45 },
    }), []);
    assert.deepEqual(validateConfig('model', { model_code: 'qwen3:8b' }), []);
    assert.ok(validateConfig('model', { model_code: 'invalid id' }).length);
  });
  it('rejects arbitrary routing bodies, duplicate slugs and invalid parameter values', () => {
    for (const routing of [{ only: ['nvidia', 'nvidia'] }, { allow_fallbacks: true }, { only: [] }, { zdr: 'true' }, { data_collection: 'allow' }]) {
      assert.ok(validateConfig('model', { model_code: 'demo', routing }).some(d => d.code === 'invalid_routing'));
    }
    assert.ok(validateConfig('model', { model_code: 'demo', default_params: { top_p: 0 } }).some(d => d.code === 'invalid_parameter'));
    assert.ok(validateConfig('model', { model_code: 'demo', pricing: { image_per_1m_usd: -1 } }).some(d => d.code === 'invalid_price'));
  });
  it('validates native Ollama and refuses unsupported dialects and capabilities', () => {
    const native = { protocol: 'https-json', endpoint: 'https://example.test', credential_ref: 'security:demo', provider: 'ollama', dialect: 'ollama_native', capabilities: ['vision', 'embeddings'] };
    assert.deepEqual(validateConfig('connection', native), []);
    assert.deepEqual(validateConfig('connection', { protocol: 'http-json', endpoint: 'http://127.0.0.1:11434', provider: 'ollama', dialect: 'ollama_native' }), []);
    for (const patch of [{ endpoint: 'https://example.test/v1' }, { endpoint: 'https://example.test/api/' }, { provider: 'openrouter' }, { dialect: 'custom_json' }, { capabilities: ['rerank'] }, { auth: 'basic' }]) {
      assert.ok(validateConfig('connection', { ...native, ...patch }).some(d => d.code === 'unsupported_adapter'));
    }
    assert.ok(validateConfig('connection', { ...native, auth: 'api_key_header' }).some(d => d.code === 'invalid_auth_header'));
    assert.deepEqual(validateConfig('connection', { ...native, auth: 'api_key_header', auth_header_name: 'x-api-key' }), []);
    assert.ok(validateConfig('connection', { protocol: 'http-json', endpoint: 'http://192.0.2.1:11434', provider: 'ollama', dialect: 'ollama_native' }).some(d => d.code === 'insecure_http'));
    assert.ok(validateConfig('connection', { protocol: 'http-json', endpoint: 'http://127.0.0.1:11434', credential_version: 1 }).some(d => d.code === 'insecure_http'));
  });
});
