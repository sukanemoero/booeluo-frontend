import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { classifyGatewayRoute } from '../../scripts/gateway-policy.ts';
import { createCoreLibraryAPI } from '../../src/features/library/core-live.ts';

describe('Core-mode library & credential BFF routes', () => {
  it('allows credential upload/metadata/revoke via client access', () => {
    const up = classifyGatewayRoute('POST', '/v1/credentials/openai-main');
    assert.ok(up);
    assert.equal(up.access, 'client');
    assert.equal(up.body, 'json');

    const meta = classifyGatewayRoute('GET', '/v1/credentials/openai-main/metadata');
    assert.ok(meta);
    assert.equal(meta.access, 'client');

    const rev = classifyGatewayRoute('POST', '/v1/credentials/openai-main/revoke');
    assert.ok(rev);
    assert.equal(rev.access, 'client');
  });

  it('CoreLibraryAPI targets /core/v1/posts and /core/v1/posts/:id/tags/additive', async () => {
    const calls: string[] = [];
    const api = createCoreLibraryAPI({
      async get(path) {
        calls.push(`GET ${path}`);
        if (path === '/core/v1/posts') {
          return {
            items: [{
              id: 7, md5: 'abc', file_ext: 'png', file_size: 100,
              width: 10, height: 10, rating: 's', status: 'active',
              tags: ['cat'], score: 0, created_at: '2026-12-26T00:00:00Z',
            }],
            next: null,
          };
        }
        return {
          id: 7, md5: 'abc', file_ext: 'png', file_size: 100,
          width: 10, height: 10, rating: 's', status: 'active',
          tags: ['cat', 'cute'], score: 0, created_at: '2026-12-26T00:00:00Z',
        };
      },
      async post(path) {
        calls.push(`POST ${path}`);
        return { post_id: 7, tags: ['cat', 'cute'], added: ['cute'], skipped: [] };
      },
    });
    const page = await api.listPosts({ tags: 'cat', sort: 'newest', limit: 20 });
    assert.equal(page.items.length, 1);
    assert.equal(page.items[0]?.media?.preview, '/core/v1/posts/7/preview');
    assert.equal(page.items[0]?.media?.original, '/core/v1/posts/7/original');
    await api.updateMetadata({ instanceId: 'core', postId: '7' }, { addTags: ['cute'], removeTags: [], expectedChange: 0 });
    assert.ok(calls.includes('GET /core/v1/posts'));
    assert.ok(calls.includes('POST /core/v1/posts/7/tags/additive'));
  });
});
