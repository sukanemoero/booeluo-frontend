import test from 'node:test';
import assert from 'node:assert/strict';
import { authorizeEndpoint, normalizeEndpoint, permittedAddress } from '../../packages/transport/endpoint.ts';
test('canonical endpoint identity and container network isolation', () => {
  assert.equal(normalizeEndpoint('HTTP://localhost:8080/').origin, 'http://127.0.0.1:8080');
  assert.equal(normalizeEndpoint('https://NAS.example:443/').origin, 'https://nas.example');
  assert.equal(authorizeEndpoint('http://127.0.0.1:8080', 3000, {}).hostname, '127.0.0.1');
  assert.throws(() => authorizeEndpoint('http://127.0.0.1:8080', 3000, { BOOELUO_GATEWAY_CONTAINER: '1', BOOELUO_GATEWAY_NETWORK_MODE: 'host' }), /endpoint_host_network_unsupported/);
  assert.throws(() => authorizeEndpoint('http://127.0.0.1:8080', 3000, { BOOELUO_GATEWAY_CONTAINER: '1', BOOELUO_GATEWAY_NETWORK_MODE: 'bridge' }), /endpoint_loopback_unavailable/);
  assert.throws(() => authorizeEndpoint('http://booeluo-api:8080', 3000, { BOOELUO_GATEWAY_CONTAINER: '1' }));
  assert.equal(authorizeEndpoint('http://booeluo-api:8080', 3000, { BOOELUO_GATEWAY_CONTAINER: '1', BOOELUO_GATEWAY_BACKEND_ENABLED: '1' }).hostname, 'booeluo-api');
});
test('reject ambiguous authorities, plaintext remote origins and prohibited addresses', () => {
  for (const value of ['http://example.com','https://user@server.example','https://server.example/a','https://server.example/?x=1','https://server.example/#x','https://2130706433','https://0177.0.0.1','https://[::1]','https://169.254.169.254','https://100.100.100.200','https://127.0.0.1:3000','https://metadata.google.internal'])
    assert.throws(()=>normalizeEndpoint(value,3000),value);
  const remote=normalizeEndpoint('https://server.example');
  assert.equal(permittedAddress('192.168.1.100',remote),true);
  assert.equal(permittedAddress('127.0.0.1',remote),false);
  assert.equal(permittedAddress('169.254.169.254',remote),false);
  assert.equal(permittedAddress('::ffff:169.254.169.254',remote),false);
  assert.equal(permittedAddress('8.8.8.8',normalizeEndpoint('http://booeluo-api:8080')),false);
});
