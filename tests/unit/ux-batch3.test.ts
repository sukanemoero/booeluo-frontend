import test from 'node:test';
import assert from 'node:assert/strict';
import { createCoreLibraryAPI } from '../../src/features/library/core-live.ts';
import type { JsonClient } from '../../src/infrastructure/http/client.ts';

function fakeHttp(handler: (method: string, path: string, query?: unknown) => unknown): JsonClient {
  return {
    async get(path, query) { return handler('GET', path, query); },
    async post(path, body) { return handler('POST', path, body); },
  };
}

test('B04/C02: Core listPosts forwards rating, match, exclude, min_width and min_height', async () => {
  let seenQuery: Record<string, unknown> | undefined;
  const api = createCoreLibraryAPI(fakeHttp((_m, path, query) => {
    assert.equal(path, '/core/v1/posts');
    seenQuery = query as Record<string, unknown>;
    return {
      items: [{
        id: 42,
        tags: ['night'],
        width: 900,
        height: 1200,
        file_ext: 'png',
        rating: 's',
        status: 'active',
        is_favorite: true,
        tag_types: { night: 'general' },
      }],
      next: null,
      sort: 'oldest',
      collection: 'favorites',
      filters_applied: true,
    };
  }));

  const page = await api.listPosts({
    tags: 'night',
    sort: 'oldest',
    collection: 'favorites',
    rating: 's',
    match: 'exact',
    exclude: 'dog',
    minWidth: 400,
    minHeight: 400,
    limit: 20,
  });

  assert.equal(seenQuery?.rating, 's');
  assert.equal(seenQuery?.match, 'exact');
  assert.equal(seenQuery?.exclude, 'dog');
  assert.equal(seenQuery?.min_width, 400);
  assert.equal(seenQuery?.min_height, 400);
  assert.equal(seenQuery?.collection, 'favorites');
  assert.equal(page.items[0]?.isFavorite, true);
  assert.deepEqual(page.items[0]?.tagTypes, { night: 'general' });
});
