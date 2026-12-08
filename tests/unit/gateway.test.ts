import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyGatewayRoute, isLocalRequest, parseUpstream } from '../../scripts/gateway.ts';
test('gateway operations and administrator reads are explicitly scoped', () => {
  assert.equal(classifyGatewayRoute('GET', '/v1/booru/posts/1')?.access, 'client');
  assert.equal(classifyGatewayRoute('GET', '/v1/booru/posts/1/media/preview')?.response, 'media');
  assert.equal(classifyGatewayRoute('GET', '/v1/system/health')?.access, 'admin');
  assert.equal(classifyGatewayRoute('GET', '/health/ready')?.access, 'public');
  assert.equal(classifyGatewayRoute('GET', '/v1/system/providers')?.access, 'admin');
  for (const path of ['/v1/admin/transfer-approvals', '/v1/session', '/v1/booru/posts/1/../2', '/v1/booru/posts/%31', '/v1/writeback/run', '/metrics', '/v1/booru/posts/1/media/foo'])
    assert.equal(classifyGatewayRoute('GET', path), null);
  assert.equal(classifyGatewayRoute('POST', '/v1/booru/posts/1'), null);
});
test('gateway rejects DNS rebinding and other origins', () => {
  assert.equal(isLocalRequest({ host: '127.0.0.1:3000', origin: 'http://127.0.0.1:3000', 'sec-fetch-site': 'same-origin' }, 3000), true);
  assert.equal(isLocalRequest({ host: 'attacker.test:3000' }, 3000), false);
  assert.equal(isLocalRequest({ host: '127.0.0.1:3000', origin: 'http://127.0.0.1:8000' }, 3000), false);
  assert.equal(isLocalRequest({ host: '127.0.0.1:3000', 'sec-fetch-site': 'cross-site' }, 3000), false);
});
test('upstream cannot be arbitrary, credentialed or recursive', () => {
  assert.equal(parseUpstream('http://127.0.0.1:46273', 3000).port, '46273');
  for (const url of ['https://127.0.0.1:46273', 'http://localhost:46273', 'http://127.0.0.1:3000', 'http://user@127.0.0.1:46273', 'http://127.0.0.1:46273/a', 'http://127.0.0.1:46273?q=x'])
    assert.throws(() => parseUpstream(url, 3000));
});

test('only explicit same-origin POST is permitted', () => {
  assert.equal(isLocalRequest({ host: '127.0.0.1:3000' }, 3000, 'POST'), false);
  assert.equal(isLocalRequest({ host: '127.0.0.1:3000', origin: 'http://127.0.0.1:3000' }, 3000, 'POST'), true);
  assert.equal(classifyGatewayRoute('POST', '/v1/uploads')?.body, 'upload');
  assert.equal(classifyGatewayRoute('POST', '/v1/search/text')?.body, 'json');
  assert.equal(classifyGatewayRoute('POST', '/v1/admin/transfer-approvals'), null);
});
