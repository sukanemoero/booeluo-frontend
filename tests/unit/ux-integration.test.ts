import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { isAppPath } from '../../scripts/http-policy.ts';
import { classifyCoreRoute, validateCoreQuery } from '../../scripts/bff/core-policy.ts';
import { classifyGatewayRoute, bodyPolicy } from '../../scripts/gateway-policy.ts';
import { PreferencesSyncController } from '../../src/features/core-registry/preferences-sync.ts';
import type { CoreResource, UserPreferences } from '../../src/features/core-registry/contract.ts';
import { mapResourceImpact } from '../../src/features/core-registry/live.ts';
import { matchesImpact, impactSummary } from '../../src/features/ai-providers/impact.ts';
import { createLiveReviewAPI, mapReviewItem } from '../../src/features/review/live.ts';
import { sameReviewItem } from '../../src/features/review/review-evidence.ts';
import { createCoreLibraryAPI } from '../../src/features/library/core-live.ts';

const uuid = '10000000-0000-4000-8000-000000000051';
const prefs: UserPreferences = {
  generation: 7,
  displayName: null,
  avatarPostId: null,
  theme: 'dark',
  density: 'normal',
  ratingDisplay: 'conceal_high',
};

test('S01 S02 SPA fallback for dedicated pages and strict account routes', () => {
  for (const path of ['/settings/interface', '/settings/account', '/ai-providers/connections/123'])
    assert.ok(isAppPath(path));
  assert.equal(isAppPath('/settings/account/extra'), false);
  for (const [method, scope] of [
    ['GET', 'core.library.read'],
    ['POST', 'core.library.write'],
  ] as const) {
    const r = classifyCoreRoute(method, '/core/v1/me/preferences');
    assert.equal(r.kind, 'allow');
    assert.equal(r.route.requiredScope, scope);
    assert.equal(validateCoreQuery(r.route, '?user_id=42'), false);
  }
});

test('S01 S02 a generation conflict blocks automatic retries until fresh hydration', async () => {
  let calls = 0,
    errors = 0;
  const sync = new PreferencesSyncController(
    async () => {
      if (++calls === 1) throw new Error('stale');
      return prefs;
    },
    () => {},
    () => {
      errors++;
    },
  );
  sync.hydrate('A', prefs);
  sync.enqueue('A', { theme: 'system' });
  await setImmediate();
  sync.enqueue('A', { theme: 'light' });
  await setImmediate();
  assert.equal(calls, 1);
  assert.equal(errors, 1);
  sync.hydrate('A', prefs);
  sync.enqueue('A', { theme: 'light' });
  await setImmediate();
  assert.equal(calls, 2);
});

test('S02 late response after account switch must never publish the previous name', async () => {
  let release!: (p: UserPreferences) => void;
  const first = new Promise<UserPreferences>((resolve) => {
    release = resolve;
  });
  const results: (string | null)[] = [];
  const controller = new PreferencesSyncController(
    async (generation, changes) => {
      assert.equal(generation, 7);
      return changes.display_name === 'A' ? first : { ...prefs, displayName: 'B', generation: 8 };
    },
    (s) => {
      results.push(s.displayName);
    },
    () => assert.fail(),
  );
  controller.hydrate('A', prefs);
  controller.enqueue('A', { display_name: 'A' });
  controller.reset();
  controller.hydrate('B', prefs);
  controller.enqueue('B', { display_name: 'B' });
  release({ ...prefs, displayName: 'A', generation: 99 });
  await setImmediate();
  assert.deepEqual(results, ['B']);
});

test('S06 S07 two paths to one profile count once, archive fails closed', () => {
  const target = { id: 1, generation: 3 } as CoreResource;
  const row = (id: number, kind: string) => ({
    resource_id: id,
    revision_id: 10 + id,
    kind,
    name: 'fixture',
    depth: kind === 'model' ? 1 : 2,
  });
  for (const [models, profiles] of [
    [2, 1],
    [8, 3],
  ] as const) {
    const affected = Array.from({ length: models }, (_, i) => row(2 + i, 'model'));
    for (let j = 0; j < profiles; j++) affected.push(row(30 + j, 'profile'), row(30 + j, 'profile'));
    const data = mapResourceImpact({ resource_id: 1, generation: 3, complete: true, blocked: false, affected });
    assert.equal(data.affected.length, models + profiles);
    assert.ok(impactSummary(data).includes(models + ' 個模型、' + profiles + ' 個 Profile'));
    assert.equal(matchesImpact(target, data, 'archive'), false);
    assert.equal(matchesImpact(target, { ...data, affected: [] }, 'archive'), true);
    for (const patch of [{ complete: false }, { blocked: true }, { generation: 4 }, { resourceId: 2 }]) {
      assert.equal(matchesImpact(target, { ...data, affected: [], ...patch }, 'archive'), false);
    }
  }
  const r = classifyCoreRoute('GET', '/core/v1/resources/1/impact');
  assert.equal(r.kind, 'allow');
  assert.equal(validateCoreQuery(r.route, ''), false);
  assert.equal(validateCoreQuery(r.route, 'action=activate'), false);
  assert.equal(validateCoreQuery(r.route, 'action=activate&revision_id=37'), true);
  assert.equal(validateCoreQuery(r.route, 'action=archive&action=pause'), false);
});

test('C06 C08 C09 C10 query validation rejects duplicate and unrelated filters', () => {
  for (const [path, allowed] of [
    ['/v1/jobs/attention', 'reason=uncertain&limit=20'],
    ['/v1/review/items', 'state=open&order=oldest&kind=entity_merge&unread=true&limit=20'],
    ['/v1/duplicate-groups', 'cursor=abc123&limit=20'],
    ['/v1/characters/' + uuid, 'with=' + uuid + '&limit=20'],
  ] as const) {
    const r = classifyGatewayRoute('GET', path);
    assert.ok(r);
    assert.ok(bodyPolicy(r, {}, allowed).ok);
    for (const extra of ['&limit=5', '&principal=other'])
      assert.equal(bodyPolicy(r, {}, allowed + extra).ok, false);
  }
  const one = classifyGatewayRoute('GET', '/v1/review/items/' + uuid);
  assert.equal(one?.access, 'admin');
  assert.equal(bodyPolicy(one!, {}, 'cursor=wrong').ok, false);
});

test('A08 A09 C09 direct lookup verifies identity and evidence even outside page one', async () => {
  const item = {
    id: uuid,
    kind: 'entity_merge',
    state: 'open',
    created_at: '2026-12-30T00:00:00Z',
    payload: {},
    evidence_version: 'a',
  };
  const api = createLiveReviewAPI({
    get: async (path) => {
      assert.equal(path, '/v1/review/items/' + uuid);
      return { item: { ...item, id: uuid.replace(/51$/, '52') } };
    },
    post: async () => assert.fail(),
  });
  await assert.rejects(api.getItem!(uuid));
  const a = mapReviewItem(item);
  assert.equal(sameReviewItem(a, mapReviewItem({ ...item, evidence_version: 'b' })), false);
});

test('C01 C02 legacy filters cannot silently show the whole library, favorite acknowledgments are pinned', async () => {
  let correct = false;
  const api = createCoreLibraryAPI({
    get: async () => ({
      items: [],
      collection: 'all',
      sort: 'newest',
      ...(correct ? { filters_applied: true } : {}),
    }),
    post: async (path, body) => {
      assert.equal(path, '/core/v1/posts/42/favorite');
      assert.deepEqual(body, { favorite: true });
      return { post_id: correct ? 42 : 43, is_favorite: true };
    },
  });
  const q = { tags: 'cat', sort: 'newest', limit: 10, match: 'exact', exclude: 'dog' } as const;
  const ref = { instanceId: 'core', postId: '42' };
  await assert.rejects(api.listPosts(q));
  await assert.rejects(api.setFavorite(ref, { favorite: true }));
  correct = true;
  assert.equal((await api.listPosts(q)).items.length, 0);
  assert.deepEqual(await api.setFavorite(ref, { favorite: true }), {
    kind: 'confirmed',
    value: { favorite: true },
  });
});
