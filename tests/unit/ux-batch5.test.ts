import test from 'node:test';
import assert from 'node:assert/strict';
import { createCoreLibraryExtensionsAPI, createBackendUxExtensionsAPI } from '../../src/features/library/extensions.ts';
import type { JsonClient, WritableJsonClient } from '../../src/infrastructure/http/client.ts';

function fakeWritable(handler: (method: string, path: string, payload?: unknown) => unknown): JsonClient & Pick<WritableJsonClient, 'patch'> {
  return {
    async get(path, query) { return handler('GET', path, query); },
    async post(path, body) { return handler('POST', path, body); },
    async patch(path, body) { return handler('PATCH', path, body); },
  };
}

test('C01/C04/C05/C07: Core extension adapters match wire.json shapes', async () => {
  const api = createCoreLibraryExtensionsAPI(fakeWritable((method, path, payload) => {
    if (method === 'POST' && path === '/core/v1/posts/42/favorite') {
      assert.deepEqual(payload, { favorite: true });
      return { post_id: 42, is_favorite: true };
    }
    if (method === 'POST' && path === '/core/v1/pools') {
      return { id: 1, name: 'Series', generation: 1, cover_post_id: 42, post_ids: [42, 43], post_count: 2 };
    }
    if (method === 'PATCH' && path === '/core/v1/pools/1') {
      return { id: 1, name: 'Series', generation: 2, cover_post_id: 42, post_ids: [43, 42], post_count: 2 };
    }
    if (method === 'POST' && path === '/core/v1/smart-collections') {
      return { id: 2, name: 'Night', generation: 1, filters: { tags: 'night', match: 'exact', sort: 'newest' } };
    }
    if (method === 'GET' && path === '/core/v1/trash') {
      return { items: [{ post_id: 42, generation: 2, deleted_at: '2026-12-31T00:00:00Z', restorable: true, expires_at: null }], next: null };
    }
    if (method === 'POST' && path === '/core/v1/trash/42/restore') {
      return { post_id: 42, restored: true, analysis_state: 'unknown' };
    }
    throw new Error(`unexpected ${method} ${path}`);
  }));

  const fav = await api.setFavorite(42, true);
  assert.deepEqual(fav, { postId: 42, isFavorite: true });

  const pool = await api.createPool({ name: 'Series', coverPostId: 42, postIds: [42, 43], idempotencyKey: 'k1' });
  assert.equal(pool.generation, 1);
  const reordered = await api.updatePool(1, { name: 'Series', coverPostId: 42, postIds: [43, 42], generation: 1 });
  assert.equal(reordered.generation, 2);
  assert.deepEqual(reordered.postIds, [43, 42]);

  const smart = await api.createSmartCollection({ name: 'Night', filters: { tags: 'night', match: 'exact', sort: 'newest' }, idempotencyKey: 'k2' });
  assert.equal(smart.filters.match, 'exact');

  const trash = await api.listTrash();
  assert.equal(trash.items[0]?.restorable, true);
  const restored = await api.restoreTrash(42, 2);
  assert.equal(restored.restored, true);
  assert.equal(restored.analysisState, 'unknown');
});

test('C06/C08/C10: Backend extension adapters match wire.json shapes', async () => {
  const api = createBackendUxExtensionsAPI(fakeWritable((method, path) => {
    if (method === 'GET' && path === '/v1/duplicate-groups') {
      return {
        items: [{
          id: '00000000-0000-4000-8000-000000000005',
          version: 'g1',
          reason: 'similar',
          members: [
            { asset_id: '00000000-0000-4000-8000-000000000003', revision: 1 },
            { asset_id: '00000000-0000-4000-8000-000000000004', revision: 1 },
          ],
        }],
        next: null,
      };
    }
    if (method === 'POST' && path === '/v1/duplicate-groups/00000000-0000-4000-8000-000000000005/resolution') {
      return { id: '00000000-0000-4000-8000-000000000005', resolution: 'versions' };
    }
    if (method === 'GET' && path === '/v1/jobs/attention') {
      return {
        items: [{
          asset_id: '00000000-0000-4000-8000-000000000003',
          revision: 1,
          post_id: 42,
          job_count: 5,
          reasons: ['uncertain'],
        }],
        next: null,
        total_images: 1,
      };
    }
    if (method === 'GET' && path === '/v1/characters/00000000-0000-4000-8000-000000000006') {
      return {
        id: '00000000-0000-4000-8000-000000000006',
        name: 'Character A',
        aliases: ['A'],
        works: ['Series'],
        cover_asset_id: '00000000-0000-4000-8000-000000000003',
        cover_revision: 1,
        related: [],
        images: { items: [{ asset_id: '00000000-0000-4000-8000-000000000003', revision: 1 }], next: null },
      };
    }
    throw new Error(`unexpected ${method} ${path}`);
  }));

  const dup = await api.listDuplicateGroups();
  assert.equal(dup.items[0]?.reason, 'similar');
  const resolved = await api.resolveDuplicateGroup('00000000-0000-4000-8000-000000000005', 'g1', 'versions');
  assert.equal(resolved.resolution, 'versions');

  const attn = await api.listJobAttention({ postId: 42 });
  assert.equal(attn.totalImages, 1);
  assert.equal(attn.items[0]?.jobCount, 5);

  const ch = await api.getCharacter('00000000-0000-4000-8000-000000000006');
  assert.equal(ch.name, 'Character A');
  assert.deepEqual(ch.works, ['Series']);
});
