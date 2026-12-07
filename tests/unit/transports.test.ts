import test from 'node:test';
import assert from 'node:assert/strict';
import { bodyPolicy, classifyGatewayRoute } from '../../scripts/gateway-policy.ts';
import { EventFrameParser, type StreamFrame } from '../../src/infrastructure/http/events.ts';
import { createHttpClient } from '../../src/infrastructure/http/client.ts';
test('upload policy requires bounded raw body, key and explicit external approval', () => {
  const route = classifyGatewayRoute('POST', '/v1/uploads');
  assert.ok(route);
  const headers = { 'content-type': 'image/png', 'content-length': '1024', 'idempotency-key': 'fixture-key' };
  assert.equal(bodyPolicy(route, headers, 'plan=p1-storage-v2').ok, true);
  assert.equal(bodyPolicy(route, headers, 'plan=p2-semantic-v3').ok, false);
  assert.equal(bodyPolicy(route, headers, 'plan=p2-semantic-v3&external_transfer=approve').ok, true);
  assert.equal(bodyPolicy(route, { ...headers, 'content-length': '16777217' }, 'plan=p1-storage-v2').ok, false);
  assert.equal(bodyPolicy(route, headers, 'plan=p1-storage-v2&plan=p2-semantic-v3').ok, false);
});
test('SSE parser handles split frames, CRLF and multiline data', () => {
  const parser = new EventFrameParser(); const frames: StreamFrame[] = [];
  const emit = (frame: StreamFrame) => { frames.push(frame); return true; };
  parser.push(': heartbeat\r\n\r\nid: 4\r\nevent: job.', emit);
  parser.push('state_changed\r\ndata: first\r\ndata: second\r\n\r\n', emit);
  assert.deepEqual(frames, [{ id: '4', event: 'job.state_changed', data: 'first\nsecond' }]);
});
test('mutation failures are ambiguous and are never automatically replayed', async () => {
  let count = 0;
  const client = createHttpClient(async () => { count++; throw new Error('hidden'); });
  await assert.rejects(client.post('/v1/search/text', {}), { code: 'acceptance_unknown' });
  assert.equal(count, 1);
});
