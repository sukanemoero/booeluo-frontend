import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRoute } from '../../src/app/route.ts';
import { forbiddenPath, isAppPath, safePath, staticHeaders } from '../../scripts/http-policy.ts';
test('native query and composite post identity preserve explicit semantics', () => { assert.deepEqual(parseRoute('/posts?tags=blue+-red'), { page: 'posts', tags: 'blue -red' }); assert.deepEqual(parseRoute('/posts/instance-1/1024'), { page: 'post', instanceId: 'instance-1', postId: '1024' }); });
test('malformed identifiers and unknown routes fail safely', () => { assert.equal(parseRoute('/posts/x/%xx').page, 'not-found'); assert.equal(parseRoute('/graph').page, 'graph'); assert.equal(parseRoute('/atlas').page, 'atlas'); assert.equal(parseRoute('/review').page, 'review'); assert.equal(parseRoute('/api').page, 'not-found'); });
for (const input of ['/.env', '/.env.example', '/conf/frontend.json', '/@fs/project/conf/private.local.json', '/scripts/launch.ts', '/docs/private.md', '/deploy/secrets/key.pem', '/.git/config', '/package.json'])
  test(`private path denied: ${input}`, () => assert.equal(forbiddenPath(input), true));
for (const input of ['/%2e%2e/.env', '/%252e%252e/.env', '/%00', '/%zz', '/x/../.env', '/x%5c.env'])
  test(`unsafe URL rejected: ${input}`, () => assert.equal(safePath(input), null));
test('encoded private names remain blocked', () => { const p = safePath('/%2eenv'); assert.equal(p, '/.env'); assert.ok(p && forbiddenPath(p)); });
test('API/media/missing asset URLs cannot receive SPA fallback', () => {
  for (const p of ['/api', '/v1/jobs', '/media/a', '/assets/missing.js', '/conf/a.json'])
    assert.equal(isAppPath(p), false); assert.equal(isAppPath('/posts/x/123'), true);
});
test('production policy excludes external resources and unsafe HTML', () => { assert.ok(staticHeaders['Content-Security-Policy'].includes("connect-src 'self'")); assert.ok(!staticHeaders['Content-Security-Policy'].includes('unsafe-inline')); assert.equal(staticHeaders['X-Content-Type-Options'], 'nosniff'); });
test('knowledge workspace routes use the SPA fallback without opening arbitrary subpaths', () => {
  for (const route of ['/graph', '/atlas', '/review']) {
    assert.equal(isAppPath(route), true);
    assert.equal(isAppPath(route + '/unknown'), false);
  }
});
