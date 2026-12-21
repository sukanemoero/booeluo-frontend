import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { classifyGatewayRoute, createLocalGateway, isLocalRequest, parseUpstream } from '../../scripts/gateway.ts';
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
test('LAN Host/Origin policy accepts configured host and rejects arbitrary origins', () => {
  const publicHost = '192.168.1.55';
  const host = publicHost + ':3000';
  assert.equal(isLocalRequest({ host }, 3000, 'GET', publicHost), true);
  assert.equal(isLocalRequest({ host, origin: 'http://' + host, 'sec-fetch-site': 'same-origin' }, 3000, 'POST', publicHost), true);
  assert.equal(isLocalRequest({ host }, 3000, 'POST', publicHost), false);
  assert.equal(isLocalRequest({ host, origin: 'http://127.0.0.1:3000' }, 3000, 'POST', publicHost), false);
  assert.equal(isLocalRequest({ host, origin: 'https://' + host }, 3000, 'POST', publicHost), false);
  assert.equal(isLocalRequest({ host, origin: 'http://' + host, 'sec-fetch-site': 'cross-site' }, 3000, 'POST', publicHost), false);
  assert.equal(isLocalRequest({ host: 'attacker.test:3000', origin: 'http://attacker.test:3000' }, 3000, 'POST', publicHost), false);
  assert.equal(isLocalRequest({ host: '0.0.0.0:3000' }, 3000, 'GET', publicHost), false);
  assert.equal(isLocalRequest({ host: '192.168.1.55:3001' }, 3000, 'GET', publicHost), false);
  assert.equal(isLocalRequest({ host: '127.0.0.1:3000', origin: 'http://127.0.0.1:3000' }, 3000, 'POST', publicHost), true);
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

test('gateway accepts absolute and checkout-relative credentials but never checkout files or symlinks', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'booeluo-token-'));
  try {
    const root = path.join(dir, 'frontend');
    const secrets = path.join(dir, 'secrets');
    mkdirSync(root); mkdirSync(secrets);
    const client = path.join(secrets, 'client');
    const admin = path.join(secrets, 'admin');
    writeFileSync(client, 'synthetic-client\n');
    writeFileSync(admin, 'synthetic-admin\n');
    writeFileSync(path.join(root, 'local'), 'synthetic-local');
    symlinkSync(client, path.join(secrets, 'link'));
    symlinkSync(root, path.join(secrets, 'checkout'), 'dir');
    symlinkSync(secrets, path.join(root, 'external'), 'dir');
    const env = { BOOELUO_API_URL: 'http://127.0.0.1:46273', BOOELUO_API_CLIENT_TOKEN_FILE: '../secrets/client', BOOELUO_API_ADMIN_TOKEN_FILE: admin };
    assert.equal(typeof createLocalGateway(5173, root, env), 'function');
    assert.equal(typeof createLocalGateway(5173, root, { ...env, BOOELUO_API_CLIENT_TOKEN_FILE: client, BOOELUO_API_ADMIN_TOKEN_FILE: '../secrets/admin' }), 'function');
    for (const file of ['local', path.join(root, 'local'), '../secrets/link', '../secrets/checkout/local', 'external/client', '../secrets/missing', '../secrets']) {
      assert.throws(() => createLocalGateway(5173, root, { ...env, BOOELUO_API_CLIENT_TOKEN_FILE: file }), /missing or unsafe API token file/);
    }
    assert.throws(() => createLocalGateway(5173, root, { ...env, BOOELUO_API_ADMIN_TOKEN_FILE: 'local' }), /missing or unsafe API token file/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
