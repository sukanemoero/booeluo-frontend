import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyAccessState, accessStateGuidance } from '../../src/features/auth/access-state.ts';
import { mapBuildInfo, mapResourceImpact, mapUserPreferences, mapUxFeatures, PreferencesSyncController } from '../../src/features/core-registry/index.ts';
import { classifyCoreRoute, validateCoreQuery } from '../../scripts/bff/core-policy.ts';

test('S03: classifyAccessState matches all cases.json auth matrix entries', () => {
  assert.equal(classifyAccessState({ authenticated: false }), 'login');
  assert.equal(classifyAccessState({ authenticated: false, expired: true }), 'expired');
  assert.equal(classifyAccessState({ authenticated: true, status: 403, stepUp: true }), 'step_up');
  assert.equal(classifyAccessState({ authenticated: true, status: 403 }), 'denied');
  assert.equal(classifyAccessState({ authenticated: null, status: 403 }), 'unknown');
  assert.equal(classifyAccessState({ authenticated: true, status: 503 }), 'unavailable');
  assert.equal(classifyAccessState({ authenticated: true, canWrite: false }), 'read_only');
  assert.equal(classifyAccessState({ authenticated: true, status: 429 }), 'unknown');
  assert.equal(classifyAccessState({ authenticated: true, quota: true }), 'budget');
  assert.equal(classifyAccessState({ authenticated: true, canWrite: true }), 'write');
  for (const s of ['login', 'expired', 'step_up', 'denied', 'unknown', 'unavailable', 'read_only', 'budget', 'write'] as const) {
    assert.ok(accessStateGuidance(s).nextStepLabel.length > 0);
  }
});

test('S01/S02: mapUserPreferences, mapBuildInfo, mapUxFeatures, and PreferencesSyncController coalesce edits and isolate accounts', async () => {
  const prefs = mapUserPreferences({
    generation: 2,
    display_name: 'Eluo',
    avatar_post_id: 42,
    theme: 'system',
    density: 'compact',
    rating_display: 'conceal_high',
  });
  assert.equal(prefs.generation, 2);
  assert.equal(prefs.displayName, 'Eluo');
  assert.equal(prefs.avatarPostId, 42);

  const build = mapBuildInfo({ component: 'core', version: null, commit: null, channel: null, built_at: null });
  assert.equal(build.version, null);

  assert.deepEqual(mapUxFeatures({ favorites_v1: true, pools_v1: 'yes', trash_v1: false }), { favorites_v1: true, trash_v1: false });

  const calls: Array<{ gen: number; changes: Record<string, unknown> }> = [];
  let resolveFirst!: (v: typeof prefs) => void;
  const controller = new PreferencesSyncController(
    (gen, changes) => {
      calls.push({ gen, changes });
      if (calls.length === 1) return new Promise(r => { resolveFirst = r; });
      return Promise.resolve({ ...prefs, generation: gen + 1, theme: (changes.theme as 'dark' | 'light' | 'system') ?? prefs.theme });
    },
    () => {},
    () => {},
  );
  controller.hydrate('user-a', prefs);
  controller.enqueue('user-a', { theme: 'light' });
  controller.enqueue('user-a', { theme: 'dark', density: 'technical' });
  assert.equal(calls.length, 1);
  controller.reset();
  controller.enqueue('user-a', { theme: 'system' });
  assert.equal(calls.length, 1, 'reset must block stale account writes');
  resolveFirst({ ...prefs, generation: 3 });
  await Promise.resolve();
});

test('S06/S07: mapResourceImpact deduplicates affected resources', () => {
  const impact = mapResourceImpact({
    resource_id: 1,
    generation: 3,
    complete: true,
    blocked: true,
    affected: [
      { resource_id: 2, revision_id: 22, kind: 'model', name: 'Vision', depth: 1 },
      { resource_id: 8, revision_id: 88, kind: 'model', name: 'Rating', depth: 1 },
      { resource_id: 3, revision_id: 33, kind: 'profile', name: 'Analysis', depth: 2 },
      { resource_id: 3, revision_id: 33, kind: 'profile', name: 'Analysis', depth: 2 },
    ],
  });
  assert.equal(impact.blocked, true);
  assert.equal(impact.affected.length, 3);
});

test('BFF core-policy strictly allows new contract routes and rejects bad queries', () => {
  const impactDecision = classifyCoreRoute('GET', '/core/v1/resources/1/impact');
  assert.equal(impactDecision.kind, 'allow');
  if (impactDecision.kind === 'allow') {
    assert.equal(validateCoreQuery(impactDecision.route, 'action=archive'), true);
    assert.equal(validateCoreQuery(impactDecision.route, 'action=activate&revision_id=22'), true);
    assert.equal(validateCoreQuery(impactDecision.route, 'action=delete'), false);
  }
  assert.equal(classifyCoreRoute('GET', '/core/v1/me/preferences').kind, 'allow');
  assert.equal(classifyCoreRoute('POST', '/core/v1/me/preferences').kind, 'allow');
  assert.equal(classifyCoreRoute('GET', '/core/v1/build-info').kind, 'allow');
  assert.equal(classifyCoreRoute('POST', '/core/v1/posts/42/favorite').kind, 'allow');
  assert.equal(classifyCoreRoute('GET', '/core/v1/pools').kind, 'allow');
  assert.equal(classifyCoreRoute('POST', '/core/v1/pools').kind, 'allow');
  assert.equal(classifyCoreRoute('PATCH', '/core/v1/pools/1').kind, 'allow');
  assert.equal(classifyCoreRoute('GET', '/core/v1/smart-collections').kind, 'allow');
  assert.equal(classifyCoreRoute('GET', '/core/v1/trash').kind, 'allow');
  assert.equal(classifyCoreRoute('POST', '/core/v1/trash/42/restore').kind, 'allow');
  assert.equal(classifyCoreRoute('POST', '/core/v1/posts/42/soft-delete').kind, 'allow');

  const postsDecision = classifyCoreRoute('GET', '/core/v1/posts');
  assert.equal(postsDecision.kind, 'allow');
  if (postsDecision.kind === 'allow') {
    assert.equal(validateCoreQuery(postsDecision.route, 'tags=cat&match=exact&exclude=dog&min_width=400&min_height=400'), true);
    assert.equal(validateCoreQuery(postsDecision.route, 'match=regex'), false);
    assert.equal(validateCoreQuery(postsDecision.route, 'min_width=0'), false);
  }
});
