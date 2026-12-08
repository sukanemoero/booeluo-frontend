import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiveLibraryAPI, mapBooruPost } from '../../src/features/library/live.ts';
import { createLiveSystemAPI } from '../../src/features/system/live.ts';
import type { HttpClient } from '../../src/infrastructure/http/client.ts';
const fixture = { instance_id: 'local-moebooru', id: 12, tags: ['landscape'], rating: 's', width: 100, height: 100, media: { preview: '/v1/booru/posts/12/media/preview', original: 'https://other.example/image.png' } };
test('post mapping preserves identity and rejects untrusted media paths', () => {
  const post = mapBooruPost(fixture);
  assert.equal(post.ref.postId, '12'); assert.equal(post.rating, 'safe');
  assert.equal(post.media?.preview, '/v1/booru/posts/12/media/preview'); assert.equal(post.media?.original, null);
  assert.equal(mapBooruPost({ ...fixture, media_restricted: 'quarantined' }).media?.preview, null);
  assert.throws(() => mapBooruPost({ ...fixture, id: 9007199254740992 }));
});
test('Booru pagination and tag query map to actual wire contract', async () => {
  const http: HttpClient = { async get(path, query) {
    assert.equal(path, '/v1/booru/posts'); assert.deepEqual(query, { tags: 'landscape', sort: 'id', page: 2, limit: 40 });
    return { instance_id: 'local-moebooru', page: 2, posts: [fixture], has_more: true };
  } };
  const api = createLiveLibraryAPI(http);
  const page = await api.listPosts({ tags: 'landscape', sort: 'oldest', limit: 40, cursor: '2' });
  assert.equal(page.nextCursor, '3'); assert.equal(page.total, null);
  await assert.rejects(api.listPosts({ tags: '', sort: 'oldest', limit: 40, collection: 'favorites' }));
});
test('health does not turn missing scanner, AI or admin permission into success', async () => {
  const http: HttpClient = { async get(path) {
    if (path === '/health/live') return { status: 'ok' };
    if (path === '/health/ready') return { status: 'ready' };
    if (path === '/v1/booru/posts') return { instance_id: 'local-moebooru', posts: [] };
    throw new Error('admin unavailable');
  } };
  const status = await createLiveSystemAPI(http).readHealth();
  assert.equal(status.state, 'degraded');
  assert.equal(status.services.find((s) => s.id === 'processing')?.state, 'online');
  assert.equal(status.services.find((s) => s.id === 'booru')?.state, 'online');
  assert.equal(status.services.find((s) => s.id === 'ai')?.state, 'unknown');
  assert.equal(status.aiPlanAvailable, null);
  assert.equal(status.services.find((s) => s.id === 'scanner')?.state, 'unknown');
  assert.equal(status.services.find((s) => s.id === 'workers')?.state, 'unknown');
});
