import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyCoreRoute, validateCoreQuery } from '../../scripts/bff/core-policy.ts';
import { createAccountAPI } from '../../src/features/auth/accounts.ts';
import { createLiveCoreRegistryAPI } from '../../src/features/core-registry/index.ts';

test('admin paging is GET-only, and pause is a registry write without query parameters', () => {
  for (const route of ['accounts', 'groups']) {
    const decision = classifyCoreRoute('GET', '/core/v1/admin/' + route);
    assert.ok(decision.kind === 'allow');
    assert.equal(decision.route.requiredScope, 'core.accounts.admin');
    assert.ok(validateCoreQuery(decision.route, 'after=100'));
    for (const q of ['after=0', 'after=-1', 'after=2&after=3', 'before=1']) assert.ok(!validateCoreQuery(decision.route, q));
  }
  for (const path of ['/core/v1/admin/groups', '/core/v1/resources/7/pause-state']) {
    const decision = classifyCoreRoute('POST', path);
    assert.ok(decision.kind === 'allow');
    assert.equal(decision.route.access, 'core-write');
    assert.ok(!validateCoreQuery(decision.route, 'after=1'));
  }
  assert.notEqual(classifyCoreRoute('GET', '/core/v1/resources/7/pause-state').kind, 'allow');
});
test('account API drops identity records, prevents self-suspension and checks every mutation receipt', async () => {
  const signal = new AbortController().signal;
  const user = { user_id: 2, name: 'Mock', is_admin: false, level: 20, state: 'active', identities: ['private'] };
  const calls: string[] = [];
  const api = createAccountAPI({
    async get(path, query) {
      if (path === '/core/v1/me') return { ...user, account_state: 'active', groups: [{ id: 4, name: 'Test' }] };
      assert.equal(query?.after, '1');
      return { items: [user], next: '2' };
    },
    async post(path, body) {
      calls.push(path);
      if (path.endsWith('/suspend')) return { user_id: 2, state: 'suspended' };
      if (path.endsWith('/groups')) return { id: 4, name: 'Test' };
      if (path.endsWith('/members')) { assert.deepEqual(body, { user_id: 2 }); return { group_id: 4, user_id: 2 }; }
      return { user_id: 3, state: 'active' };
    },
    async delete(path) { calls.push(path); return { group_id: 4, user_id: 2, removed: true }; },
    async patch() { assert.fail(); },
  });
  assert.equal((await api.me(signal)).groups[0]?.name, 'Test');
  assert.deepEqual((await api.accounts(signal, '1')).items, [{ userId: 2, name: 'Mock', level: 20, state: 'active', admin: false }]);
  await assert.rejects(api.suspend(2, 2, true, signal));
  await assert.rejects(api.createGroup(' '.repeat(20), signal));
  assert.deepEqual(calls, []);
  await api.suspend(1, 2, true, signal);
  await assert.rejects(api.suspend(1, 2, false, signal));
  await api.createGroup('Test', signal);
  await api.membership(4, 2, true, signal);
  await api.membership(4, 2, false, signal);
  assert.deepEqual(calls, ['accounts/2/suspend', 'accounts/2/reactivate', 'groups', 'groups/4/members', 'groups/4/members/2'].map(p => '/core/v1/admin/' + p));
});
test('pause mutation sends a generation and fails closed on a mismatched receipt', async () => {
  const api = createLiveCoreRegistryAPI({
    async post(path, body) {
      assert.equal(path, '/core/v1/resources/7/pause-state');
      assert.equal((body as {generation:number}).generation, 3);
      return { id: 7, kind: 'connection', name: 'Mock', generation: 4, active_revision_id: 9, paused: true };
    },
    async get() { assert.fail(); }, async patch() { assert.fail(); }, async delete() { assert.fail(); },
  });
  assert.equal((await api.setPaused!(7, { paused: true, generation: 3 })).paused, true);
  await assert.rejects(api.setPaused!(7, { paused: false, generation: 3 }));
});
