import test from 'node:test';
import assert from 'node:assert/strict';
import { concealContentRating, concealReason } from '../../src/features/library/content-rating.ts';
import { createCoreLibraryAPI, createCoreUploadViewer } from '../../src/features/library/core-live.ts';
import { validateCoreTags } from '../../src/features/library/live.ts';
import { createLiveReviewAPI } from '../../src/features/review/live.ts';
import { viewerConcealed } from '../../src/features/image-viewer/index.ts';
import type { JsonClient } from '../../src/infrastructure/http/client.ts';

function fakeHttp(handler: (method: string, path: string, bodyOrQuery?: unknown) => unknown): JsonClient {
  return {
    async get(path, query) { return handler('GET', path, query); },
    async post(path, body) { return handler('POST', path, body); },
  };
}

const sampleCorePost = (overrides: Record<string, unknown> = {}) => ({
  id: 45,
  tags: ['a', 'b'],
  rating: 'e',
  width: 800,
  height: 1200,
  file_ext: 'png',
  status: 'active',
  tag_digest: 'sha256:' + 'a'.repeat(64),
  ...overrides,
});

test('A01: concealContentRating and viewerConcealed honor native rating when AI rating is missing', () => {
  // cases.json rating matrix
  assert.equal(concealContentRating(null, 'conceal_high', 'explicit'), true);
  assert.equal(concealContentRating({ rating: 'questionable', analysisState: 'succeeded', detailState: 'skipped', schemaVersion: 1 }, 'conceal_high', 'safe'), true);
  assert.equal(concealContentRating({ rating: 'general', analysisState: 'succeeded', detailState: 'skipped', schemaVersion: 1 }, 'conceal_high', 'explicit'), true);
  assert.equal(concealContentRating(null, 'conceal_high', null), false);
  assert.equal(concealContentRating(null, 'conceal_unrated', null), true);
  assert.equal(concealContentRating(null, 'conceal_unrated', 'safe'), false);
  assert.equal(concealContentRating({ rating: 'explicit', analysisState: 'succeeded', detailState: 'skipped', schemaVersion: 1 }, 'show', 'explicit'), false);

  assert.match(concealReason(null, 'explicit'), /原圖分級/);
  assert.match(concealReason({ rating: 'questionable', analysisState: 'succeeded', detailState: 'skipped', schemaVersion: 1 }, 'safe'), /AI 分級/);
  assert.equal(viewerConcealed({ rating: null, nativeRating: 'explicit' }, 'conceal_high'), true);
  assert.equal(viewerConcealed({ rating: null, nativeRating: 'safe' }, 'conceal_unrated'), false);
});

test('Core upload history checks the native rating before offering a thumbnail', async () => {
  for (const [rating, blocked] of [['s', false], ['q', true], ['e', true]] as const) {
    const read = createCoreUploadViewer(createCoreLibraryAPI(fakeHttp((method, path) => {
      assert.equal(method, 'GET');
      assert.equal(path, '/core/v1/posts/45');
      return sampleCorePost({ rating });
    })));
    const image = await read('45', 1, 'receipt', new AbortController().signal);
    assert.equal(viewerConcealed(image, 'conceal_high'), blocked);
    assert.equal(viewerConcealed(image, 'conceal_unrated'), blocked);
    assert.equal(image.original, undefined);
  }
});

test('A02: Core post maps tag_digest and updateMetadata sends only new tags with idempotency key', async () => {
  const calls: Array<{ method: string; path: string; payload: unknown }> = [];
  let updated = false;
  const api = createCoreLibraryAPI(fakeHttp((method, path, payload) => {
    calls.push({ method, path, payload });
    if (method === 'POST' && path === '/core/v1/posts/45/tags/additive') {
      updated = true;
      return { tags: ['a', 'b', 'c'], tag_digest: 'sha256:' + 'b'.repeat(64) };
    }
    if (method === 'GET' && path === '/core/v1/posts/45') {
      return updated ? sampleCorePost({ tags: ['a', 'b', 'c'], tag_digest: 'sha256:' + 'b'.repeat(64) }) : sampleCorePost();
    }
    throw new Error(`unexpected ${method} ${path}`);
  }));

  const post = await api.getPost({ instanceId: 'core', postId: '45' });
  assert.equal(post.tagDigest, 'sha256:' + 'a'.repeat(64));
  assert.equal(post.edits?.edit_tags?.supported, true);
  assert.equal(post.edits?.edit_tags?.concurrency, 'additive');

  await api.updateMetadata(post.ref, {
    addTags: ['c', 'c'],
    removeTags: [],
    expectedTagDigest: post.tagDigest,
    idempotencyKey: 'idem-45-c',
  });
  assert.deepEqual(calls[1]?.payload, {
    idempotency_key: 'idem-45-c',
    add_tags: ['c'],
    expected_tag_digest: 'sha256:' + 'a'.repeat(64),
  });
});

test('A03: Core listHistory supports cursor and limit pagination', async () => {
  const queries: unknown[] = [];
  const api = createCoreLibraryAPI(fakeHttp((_m, path, query) => {
    assert.equal(path, '/core/v1/ingestions');
    queries.push(query);
    if (!query || !(query as { before?: string }).before) {
      return {
        items: [{ ingestion_id: '00000000-0000-4000-a000-000000000050', status: 'published', post_id: 50, created_at: '2026-12-31T00:00:00Z' }],
        next: '00000000-0000-4000-a000-000000000001',
      };
    }
    return {
      items: [{ ingestion_id: '00000000-0000-4000-a000-000000000001', status: 'published', post_id: 51, created_at: '2026-12-31T00:00:01Z' }],
      next: null,
    };
  }));

  const p1 = await api.listHistory({ limit: 50 });
  assert.equal(p1.nextCursor, '00000000-0000-4000-a000-000000000001');
  const p2 = await api.listHistory({ limit: 50, cursor: p1.nextCursor! });
  assert.equal(p2.nextCursor, null);
  assert.equal(p2.items[0]?.post?.postId, '51');
});

test('A04: validateCoreTags matches Gateway constraints and cases.json', () => {
  assert.equal(validateCoreTags('landscape sunset'), 'landscape sunset');
  assert.equal(validateCoreTags(''), '');
  assert.equal(validateCoreTags('あおい_空 山'), 'あおい_空 山');
  assert.throws(() => validateCoreTags('landscape -duplicate'), /排除/);
  assert.throws(() => validateCoreTags('a b c d e f g'), /最多支援六個/);
  assert.throws(() => validateCoreTags('night*'), /不合法/);
  assert.throws(() => validateCoreTags('night\nblue'), /空格/);
  assert.throws(() => validateCoreTags('order:id'), /不合法/);
  assert.throws(() => validateCoreTags('x'.repeat(65) + ' ' + 'x'.repeat(65) + ' ' + 'x'.repeat(65) + ' ' + 'x'.repeat(65)), /256/);
});

test('A06: Core listPools throws unsupported instead of empty list', async () => {
  let gets = 0;
  const api = createCoreLibraryAPI(fakeHttp(() => { gets += 1; return {}; }));
  await assert.rejects(() => api.listPools({ limit: 20 }), (err: { code?: string }) => err.code === 'unsupported');
  assert.equal(gets, 0);
});

test('A09: ReviewAPI supports getItem lookup and optional cursor/kind/order/unread query params', async () => {
  const seen: Array<{ method: string; path: string; payload: unknown }> = [];
  const item = {
    id: '00000000-0000-4000-8000-000000000051',
    kind: 'entity_merge',
    state: 'approved',
    node_a: '00000000-0000-4000-8000-000000000001',
    node_b: '00000000-0000-4000-8000-000000000002',
    created_at: '2026-12-31T00:00:00Z',
    evidence_version: 'e1',
    has_unread_evidence: true,
    payload: {},
  };
  const api = createLiveReviewAPI(fakeHttp((method, path, payload) => {
    seen.push({ method, path, payload });
    if (method === 'GET' && path === '/v1/review/items/00000000-0000-4000-8000-000000000051') return { item };
    if (method === 'GET' && path === '/v1/review/items') return { items: [item], next: 'c2' };
    throw new Error(`unexpected ${method} ${path}`);
  }));

  const lookedUp = await api.getItem!('00000000-0000-4000-8000-000000000051');
  assert.equal(lookedUp.state, 'approved');
  assert.equal(lookedUp.evidenceVersion, 'e1');
  assert.equal(lookedUp.hasUnreadEvidence, true);

  const page = await api.listItemsPage!({ state: 'open', limit: 50, cursor: 'c1', kind: 'entity_merge', order: 'oldest', unread: true });
  assert.equal(page.next, 'c2');
  assert.deepEqual(seen[1]?.payload, { state: 'open', limit: 50, cursor: 'c1', kind: 'entity_merge', order: 'oldest', unread: 'true' });
});

test('A10: Core Post never aliases sample to original', async () => {
  const api = createCoreLibraryAPI(fakeHttp(() => sampleCorePost()));
  const post = await api.getPost({ instanceId: 'core', postId: '45' });
  assert.equal(post.media?.preview, '/core/v1/posts/45/preview');
  assert.equal(post.media?.sample, null);
  assert.equal(post.media?.original, '/core/v1/posts/45/original');
});
