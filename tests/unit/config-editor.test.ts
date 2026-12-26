import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseStrictJson } from '../../src/shared/config-editor/json-codec.ts';
import { parseStrictYaml } from '../../src/shared/config-editor/yaml-codec.ts';
import { validateConfig, redactForExport } from '../../src/shared/config-editor/validator.ts';
import { createDraftState, switchEditorMode, updateRawText, undoDraft, redoDraft, exportDraft } from '../../src/shared/config-editor/state.ts';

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
