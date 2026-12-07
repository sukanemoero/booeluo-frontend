import test from 'node:test';
import assert from 'node:assert/strict';
import { StatusController, createOfflineSystemAPI } from '../../src/features/system/index.ts';
import type { SystemHealth } from '../../src/features/system/index.ts';
test('offline at bootstrap and after manual check; no empty success', async () => { const c = new StatusController(createOfflineSystemAPI(), 100); assert.equal(c.getSnapshot().state, 'offline'); await c.check(); assert.equal(c.getSnapshot().state, 'offline'); assert.equal(c.getSnapshot().checking, false); assert.equal(c.getSnapshot().reason, 'adapter_not_installed'); assert.ok(c.getSnapshot().services.every((s) => s.state === 'unknown')); c.dispose(); });
test('server failure produces offline, not a crashed shell or stale online badge', async () => {
  let online = true; const c = new StatusController({
    readHealth: async () => {
      if (online)
        return { state: 'online', services: [], observedAt: 'test' }; throw new TypeError('SECRET_INTERNAL_PATH');
    }
  }, 100); await c.check(); assert.equal(c.getSnapshot().state, 'online'); online = false; await c.check(); assert.equal(c.getSnapshot().state, 'offline'); assert.ok(!JSON.stringify(c.getSnapshot()).includes('SECRET_INTERNAL_PATH')); c.dispose();
});
test('timeout is bounded even when an adapter ignores abort', async () => { const c = new StatusController({ readHealth: () => new Promise(() => { }) }, 5); await c.check(); assert.equal(c.getSnapshot().state, 'offline'); assert.equal(c.getSnapshot().reason, 'timeout'); c.dispose(); });
test('late result cannot replace a newer offline snapshot', async () => { let resolveOld: ((value: SystemHealth) => void) | undefined; let count = 0; const c = new StatusController({ readHealth: () => ++count === 1 ? new Promise<SystemHealth>((resolve) => { resolveOld = resolve; }) : Promise.reject(new Error('offline')) }, 100); const old = c.check(); await c.check(); assert.ok(resolveOld); resolveOld({ state: 'online', services: [], observedAt: 'old' }); await old; assert.equal(c.getSnapshot().state, 'offline'); c.dispose(); });
test('teardown prevents late updates and duplicate subscriptions', async () => { const c = new StatusController(createOfflineSystemAPI(), 100); let count = 0; const unsub = c.subscribe(() => count++); unsub(); const check = c.check(); c.dispose(); await check; assert.equal(count, 0); });
test('dispose releases a check even when the adapter ignores its abort signal', async () => {
  const c = new StatusController({ readHealth: () => new Promise(() => { }) }, 60000);
  const pending = c.check();
  c.dispose();
  await pending;
  assert.equal(c.getSnapshot().state, 'offline');
});
