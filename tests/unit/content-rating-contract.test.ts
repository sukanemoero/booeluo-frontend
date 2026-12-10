import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiveLibraryAPI, metadataPayload } from '../../src/features/library/live.ts';
import type { HttpClient } from '../../src/infrastructure/http/client.ts';

// Same backend projection is consumed by all three native post read paths.
// No per-post enrichment fetch, provider request or metadata write is needed.
test('rating metadata survives list, detail and pool reads without changing native contracts', async () => {
  const assetId = '00000000-0000-4000-8000-000000000001';
  let nsfw: Record<string, unknown> = { rating: 'questionable', analysis_state: 'succeeded', detail_state: 'succeeded', schema_version: 1, categories: ['sexual_suggestiveness'] };
  const fixture = () => ({ instance_id: 'demo', id: 12, rating: 's', status: 'active', change: 4, width: 100, height: 100,
    tags: ['landscape'], processing: { asset_id: assetId, revision: 1, metadata: { nsfw } },
    media: { preview: '/v1/booru/posts/12/media/preview' } });
  const calls: string[] = [];
  const http: HttpClient = { async get(path, query) {
    calls.push(path);
    switch (path) {
      case '/v1/booru/posts':
        assert.equal(query?.page, 2);
        assert.equal(query?.tags, 'landscape');
        return { instance_id: 'demo', page: 2, has_more: true, posts: [fixture()] };
      case '/v1/booru/posts/12': return fixture();
      case '/v1/booru/pools/3': return { id: 3, page: 1, post_count: 1, name: 'fixture', posts: [fixture()] };
      default: throw new Error('Unexpected request: ' + path);
    }
  } };
  const api = createLiveLibraryAPI(http);
  const list = await api.listPosts({ tags: 'landscape', sort: 'newest', limit: 24, cursor: '2' });
  const detail = await api.getPost({ instanceId: 'demo', postId: '12' });
  const pool = await api.getPool('3', { limit: 40 });
  assert.equal(list.nextCursor, '3');
  assert.equal(detail.nsfw?.rating, 'questionable');
  assert.deepEqual(detail.nsfw?.categories, ['sexual_suggestiveness']);
  assert.deepEqual(list.items[0], detail);
  assert.deepEqual(pool.posts.items[0], detail);
  assert.equal(detail.rating, 'safe');
  assert.deepEqual(detail.tags, ['landscape']);
  assert.equal(detail.asset?.contentRevision, '1');
  assert.deepEqual(calls, ['/v1/booru/posts', '/v1/booru/posts/12', '/v1/booru/pools/3']);

  nsfw = { rating: 'general', analysis_state: 'succeeded', detail_state: 'skipped', schema_version: 1 };
  const updated = await api.getPost(detail.ref);
  assert.equal(updated.nsfw?.rating, 'general');
  assert.equal(updated.nsfw?.categories, undefined);
  assert.equal(detail.nsfw?.rating, 'questionable');
  assert.deepEqual(updated.ref, detail.ref);
  assert.deepEqual(updated.media, detail.media);
  assert.equal(updated.rating, detail.rating);
  assert.deepEqual(metadataPayload({ expectedChange: 4, addTags: [], removeTags: [], rating: 'explicit' }), { expected_change: 4, rating: 'e' });
});
