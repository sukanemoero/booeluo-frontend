import test from 'node:test';
import assert from 'node:assert/strict';
import { recallWindow, searchDepths, validCandidateWindow } from '../../src/features/search/search-policy.ts';
import { emptyTarget, presentResult, rawNumber, resolveMultiTargets, resolveTarget, validRevision } from '../../src/features/search/presentation.ts';
import { buildSearchRequest, createLiveTextSearch, mapCatalog, mapTextSet } from '../../src/features/search/live.ts';
import type { TextSpace } from '../../src/features/search/live.ts';

const id = '00000000-0000-4000-8000-000000000001';
const asset = '00000000-0000-4000-8000-000000000002';
const first = '00000000-0000-4000-8000-000000000003';
const second = '00000000-0000-4000-8000-000000000004';
const catalog = { spaces: [], rerankProfiles: [] };
const rawCatalog = { spaces: [], rerank_profiles: [] };
const plan = { version: 'adaptive-retrieval.v1', intent: 'auto', strategy: 'weighted_rrf', candidate_window: 128, channels: [], union_count: 88, eligible_count: 42 };
const candidate = (candidate_id: string, ordinal: number, score: number | null, coverage: number | null) => ({
  candidate_id, ordinal, asset_id: asset, revision: 1, components: [],
  assessment: { ranking_score: score, coverage, upper_bound: 1, signals: [] },
});

test('depth expands actual adaptive recall within top_k..128; never changes result limit', () => {
  assert.deepEqual(searchDepths.map(d => recallWindow(d, 40)), [40, 80, 128]);
  for (const k of [1, 10, 40, 100]) {
    const windows = [recallWindow('fast', k), recallWindow('balanced', k), recallWindow('deep', k)];
    assert.ok(windows.every(w => validCandidateWindow(w, k)));
    assert.ok(windows[0]! <= windows[1]! && windows[1]! <= windows[2]!);
  }
  assert.throws(() => recallWindow('deep', 0));
  assert.throws(() => recallWindow('deep', 101));
});

test('adaptive request preserves explicit intent, strategy, roles and consent; validates recall window', () => {
  const base = { mode: 'adaptive', text: 'night', adaptive: { intent: 'mood', strategy: 'weighted_score', roles: ['affective'], candidate_window: 128 }, limit: 40 } as const;
  assert.deepEqual(buildSearchRequest(base, catalog, true), { path: '/v1/search/text', body: { text: 'night', top_k: 40, adaptive: { intent: 'mood', candidate_window: 128, strategy: 'weighted_score', roles: ['affective'] } } });
  assert.throws(() => buildSearchRequest(base, catalog, false));
  for (const w of [0, 39, 129, 40.5, NaN, Infinity]) assert.throws(() => buildSearchRequest({ ...base, adaptive: { ...base.adaptive, candidate_window: w } }, catalog, true));
  const legacy = { intent: 'mood', strategy: 'weighted_score', roles: ['affective'] } as const;
  assert.deepEqual(buildSearchRequest({ ...base, adaptive: legacy }, catalog, true).body, { text: 'night', top_k: 40, adaptive: { intent: 'mood', strategy: 'weighted_score', roles: ['affective'] } });
});

test('local deep search sends a bounded window but no query text and needs no provider catalog', async () => {
  let posted = 0;
  const api = createLiveTextSearch({ async get() { assert.fail('local query must not read provider catalog'); }, async post(path, body) {
    posted++;
    assert.equal(path, '/v1/search/text');
    assert.deepEqual(body, { top_k: 40, adaptive: { intent: 'tags', candidate_window: 128, required_tags: ['night'] } });
    return { candidate_set: { id, candidates: [], ranking: [] } };
  } });
  await api.run({ mode: 'adaptive', text: 'PRIVATE QUERY', adaptive: { intent: 'tags', required_tags: ['night'], candidate_window: 128 }, limit: 40 }, false);
  assert.equal(posted, 1);
});

test('nonlocal deep search still needs explicit consent; catalog cannot admit it silently', async () => {
  let reads = 0, posts = 0;
  let enabled: boolean | undefined;
  const api = createLiveTextSearch({ async get(path) { reads++; return path === '/v1/system/ai' ? { enabled, search: {} } : rawCatalog; }, async post() { posts++; return { candidate_set: { id, candidates: [], ranking: [] } }; } });
  const query = { mode: 'adaptive', text: 'night', adaptive: { intent: 'comprehensive', candidate_window: 128 }, limit: 40 } as const;
  await assert.rejects(api.run(query, false));
  assert.deepEqual([reads, posts], [0, 0]);
  await assert.rejects(api.run(query, true));
  assert.deepEqual([reads, posts], [2, 0]);
  enabled = false;
  await assert.rejects(api.run(query, true));
  assert.deepEqual([reads, posts], [4, 0]);
  enabled = true;
  await api.run(query, true);
  assert.deepEqual([reads, posts], [6, 1]);
});

test('only adaptive retrieval bounds are displayed as integer indices; retain backend order and ties', () => {
  const raw = { id, adaptive: plan, ranking_source: 'retrieval', candidates: [candidate(first, 0, .8341, .5), candidate(second, 1, .8342, 1)], ranking: [second, first] };
  const result = mapTextSet(raw);
  assert.deepEqual(result.items.map(c => c.candidateId), [second, first]);
  assert.equal(result.adaptive?.candidateWindow, 128);
  assert.deepEqual(result.items.map(c => presentResult(result, c)), [{ index: 83, coverage: 'complete' }, { index: 83, coverage: 'partial' }]);
  assert.equal(result.items[0]?.assessment?.rankingScore, .8342);
  assert.equal(rawNumber(.8342), '0.8342');
  for (const source of [null, 'rerank:some-run', 'unknown']) assert.equal(presentResult({ ...result, rankingSource: source }, result.items[0]!).index, null);
  assert.equal(presentResult({ ...result, adaptive: null }, result.items[0]!).index, null);
  const unknown = mapTextSet({ ...raw, candidates: [candidate(first, 0, null, null)], ranking: [first], adaptive: { ...plan, candidate_window: 129 } });
  assert.equal(unknown.adaptive?.candidateWindow, null);
  assert.deepEqual(presentResult(unknown, unknown.items[0]!), { index: null, coverage: 'unknown' });
  const zero = mapTextSet({ ...raw, candidates: [candidate(first, 0, 0, 0)], ranking: [first] });
  assert.deepEqual(presentResult(zero, zero.items[0]!), { index: 0, coverage: 'none' });
});

test('single distance or rerank score is never promoted to adaptive index; hidden candidates stay omitted', () => {
  const result = mapTextSet({ id, ranking_source: 'retrieval', candidates: [
    { candidate_id: first, ordinal: 0, asset_id: asset, revision: 1, components: [{ origin: 'text', space_id: 'space', metric: 'cosine', distance: .05 }], fusion_score: .99 },
    { candidate_id: second, ordinal: 1, asset_id: asset, revision: 1, components: [] },
  ], ranking: [first], hidden_candidates: 1 });
  assert.equal(result.hidden, 1);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0]?.distance, .05);
  assert.equal(presentResult(result, result.items[0]!).index, null);
});

test('compatible defaults are distinct, and stale explicit selections are not silently changed', () => {
  const space = (id: string, documents: TextSpace['documents']): TextSpace => ({ id, dimension: 3, metric: 'cosine', profiles: [`q-${id}`], description: '', documents, imageOrigins: [] });
  const spaces = [space('a', ['full']), space('b', ['text', 'region']), space('region-only', ['region'])];
  assert.deepEqual(resolveMultiTargets(spaces, [emptyTarget, emptyTarget]).map(t => t.spaceId), ['a', 'b']);
  assert.deepEqual(resolveMultiTargets(spaces, [emptyTarget, { spaceId: 'a', profileId: '', scopes: [] }]).map(t => t.spaceId), ['b', 'a']);
  assert.equal(resolveMultiTargets(spaces, [emptyTarget, emptyTarget, emptyTarget])[2]?.spaceId, '');
  const stale = { spaceId: 'gone', profileId: 'removed', scopes: ['full'] } as const;
  assert.equal(resolveTarget(spaces, stale), stale);
  assert.equal(resolveTarget(spaces, { ...stale, spaceId: 'a' }).profileId, 'removed');
  assert.equal(resolveTarget(spaces, emptyTarget).spaceId, 'a');
  assert.equal(validRevision('1'), true);
  for (const v of ['', '0', '1.5', '1e3', '9007199254740992']) assert.equal(validRevision(v), false);
  assert.deepEqual(mapCatalog(rawCatalog), catalog);
});
