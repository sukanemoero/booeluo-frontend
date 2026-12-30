import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createLiveCoreRegistryAPI, serializeCoreSearchRequest, type CoreResource, type CoreRevisionDetail,
} from '../../src/features/core-registry/index.ts';
import {
  editSearchDraft, initialSearchDraft, isActiveSearchProfile, pinnedSearchProfile, searchPlan, searchRequest,
} from '../../src/features/search/core-search-plan.ts';

const row: CoreResource = {
  id: 21, activeRevisionId: 42, kind: 'profile', state: 'active', workflowContract: 'search',
  name: 'Example', generation: 3, archivedAt: null, createdAt: null, updatedAt: null,
};
const rank = { enabled: true, candidate_limit: 8, return_limit: 4, failure_policy: 'required' };
const settings = { target_representation: 'embedding', default_top_k: 2, query_modalities: ['text'], rerank: rank };
const revision: CoreRevisionDetail = {
  id: 42, resourceId: 21, kind: 'profile', createdAt: null, dependencyId: null,
  settings: { workflow_contract: 'search', search_config: settings },
  bindings: [{ role: 'query_embedding' }, { role: 'rerank' }],
};

test('search pin needs the same visible active revision and the same workflow', () => {
  const pin = { resourceId: row.id, revisionId: 42, name: row.name };
  assert.equal(pinnedSearchProfile([row], pin), row);
  assert.equal(pinnedSearchProfile([], pin), undefined);
  for (const invalid of [{...row, activeRevisionId: 43}, {...row, state: 'archived' as const},
    {...row, workflowContract: 'analysis'}]) {
    assert.equal(pinnedSearchProfile([invalid], pin), undefined);
    assert.equal(searchPlan(invalid, revision, 30), null);
  }
  for (const invalid of [{...revision, resourceId: 8}, {...revision, id: 43},
    {...revision, settings: { workflow_contract: 'analysis' }}, {...revision, bindings: [{role: 'embedding'}]},
    {...revision, bindings: [{role: 'rerank'}]}]) assert.equal(searchPlan(row, invalid, 30), null);
});

test('public active revision sets the search request and reading it never invokes a provider', async () => {
  let sent = 0;
  const fixture = (name: string) => JSON.parse(readFileSync('tests/fixtures/handoff/search-text.' + name + '.json', 'utf8'));
  const api = createLiveCoreRegistryAPI({
    async get(path, query) {
      assert.equal(path, '/core/v1/resources/21/revisions/42');
      assert.equal(query, undefined);
      return { id: 42, resource_id: 21, kind: 'profile', settings: revision.settings, bindings: revision.bindings };
    },
    async patch() { throw Error('unexpected registry edit'); },
    async delete() { throw Error('unexpected registry deletion'); },
    async post(path, body) {
      sent++;
      assert.equal(path, '/v1/core/search');
      assert.deepEqual(body, fixture('request'));
      return fixture('response');
    },
  });
  const plan = searchPlan(row, await api.getRevision(21, 42), 30)!;
  assert.equal(sent, 0);
  const draft = { ...initialSearchDraft(plan), query: ' red geometric square ' };
  assert.equal(draft.topK, '2');
  assert.equal(draft.candidates, '8');
  assert.equal(draft.returns, '2');
  assert.equal(typeof searchRequest(plan, { ...draft, textApproved: true }), 'string');
  assert.equal(typeof searchRequest(plan, { ...draft, rerankApproved: true }), 'string');
  const approved = { ...draft, textApproved: true, rerankApproved: true };
  const request = searchRequest(plan, approved);
  if (typeof request === 'string') assert.fail(request);
  const response = await api.runCoreSearch!(request);
  assert.equal(response.profileRevisionId, 42);
  assert.equal(sent, 1);
  for (const change of [{ query: 'new' }, { topK: '1' }, { candidates: '6' }, {}]) {
    const edited = editSearchDraft(approved, change);
    assert.equal(edited.textApproved || edited.rerankApproved, false);
    assert.equal(typeof searchRequest(plan, edited), 'string');
  }
});

test('required rerank cannot be bypassed or broadened and unsupported inference is never submitted', () => {
  const plan = searchPlan(row, revision, 30)!;
  const valid = { ...initialSearchDraft(plan), textApproved: true, rerankApproved: true, query: 'test', post: '19' };
  for (const change of [
    { mode: 'image_query' as const }, { rerank: false }, { policy: 'optional' as const }, { candidates: '9' },
    { returns: '3' }, { candidates: '1' }, { topK: '2.5' }, { topK: '101' }, { returns: '1e0' },
    { query: '圖'.repeat(1366) }, { mode: 'stored_vector' as const, post: '9007199254740992' },
  ]) assert.equal(typeof searchRequest(plan, { ...valid, ...change }), 'string');
});

test('stored vectors omit text and disable optional rerank explicitly when declined', () => {
  const config = { ...settings, target_representation: 'semantic', query_modalities: ['image'],
    rerank: { ...rank, failure_policy: 'optional' } };
  const plan = searchPlan(row, { ...revision, settings: { ...revision.settings, search_config: config } }, 25)!;
  const draft = { ...initialSearchDraft(plan), post: '88', query: 'omitted', rerank: false };
  assert.equal(draft.mode, 'stored_vector');
  const image = { ...draft, mode: 'image_query' as const, imageApproved: true };
  assert.equal(typeof searchRequest(plan, editSearchDraft(image, { post: '89' })), 'string');
  assert.equal(typeof searchRequest({ ...plan, image: false }, image), 'string');
  assert.equal(isActiveSearchProfile({ ...row, paused: true }), false);
  const fresh = searchRequest(plan, image);
  if (typeof fresh === 'string') assert.fail(fresh);
  assert.deepEqual(serializeCoreSearchRequest(fresh), {
    profile_resource_id: 21, profile_revision_id: 42, representation: 'semantic',
    mode: 'image_query', query_post_id: 88, top_k: 2, rerank: { enabled: false },
  });
  const request = searchRequest(plan, draft);
  if (typeof request === 'string') assert.fail(request);
  assert.deepEqual(serializeCoreSearchRequest(request), {
    profile_resource_id: 21, profile_revision_id: 42, representation: 'semantic',
    mode: 'stored_vector', post_id: 88, top_k: 2, rerank: { enabled: false },
  });
  assert.equal(typeof searchRequest(plan, { ...draft, mode: 'text_query', textApproved: true }), 'string');
  assert.equal(typeof searchRequest(plan, { ...draft, rerank: true }), 'string');
});

test('missing search config uses conservative defaults and malformed policies fail closed', () => {
  const base = { workflow_contract: 'search' };
  const plain = searchPlan(row, { ...revision, settings: base }, 25)!;
  assert.equal(plain.topK, 25);
  assert.equal(plain.rerank, 'disabled');
  assert.equal(typeof searchRequest(plain, { ...initialSearchDraft(plain), mode: 'stored_vector',
    post: '1', rerank: true, rerankApproved: true }), 'string');
  for (const search_config of [null, { default_top_k: -1 }, { target_representation: 'unknown' },
    { rerank: { enabled: 'yes' } }, { rerank: { candidate_limit: 129 } }, { rerank: { failure_policy: null } }]) {
    assert.equal(searchPlan(row, { ...revision, settings: { ...base, search_config } }, 25), null);
  }
  const required = searchPlan(row, { ...revision, settings: { ...base, search_config: { rerank: { enabled: true } } } }, 25)!;
  assert.deepEqual([required.rerank, required.candidates, required.returns], ['required', 50, 20]);
});
