import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import { CoreAnalysisBatch, parsePostIds } from '../../src/features/upload/core-analysis.ts';
import { LiveUploadQueue } from '../../src/features/upload/live-queue.ts';
import { parseUploadConfig } from '../../src/features/upload/config.ts';
import { createCoreLibraryAPI } from '../../src/features/library/core-live.ts';
import { createLiveCoreRegistryAPI } from '../../src/features/core-registry/live.ts';
import { createRecoveryAPI } from '../../src/features/image-recovery/live.ts';
import type { WritableJsonClient } from '../../src/infrastructure/http/client.ts';
import type { QueueItem } from '../../src/features/upload/queue-model.ts';
import type { RecoveryIntent } from '../../src/features/image-recovery/index.ts';

const profile = { resourceId: 9, revisionId: 10, name: 'Synthetic' };
const plan = { profile, capability: 'vision', transfer: true, run: true, input: { drafts: ['file'] } };
const draft = { id: 'file', name: 'image.png', idempotencyKey: 'key', transfer: 'awaiting_confirmation' } as QueueItem;
const stored = { ...draft, transfer: 'transferred', ingestion: 'stored', security: 'passed', plan: 'core-direct-ingestion',
  ingestionId: 'receipt', assetId: '7', resolvedAssetId: '7', post: { instanceId: 'core', postId: '7' } } as QueueItem;

function fixture() {
  let items = [draft];
  const watchers = new Set<() => void>();
  const calls: string[] = [];
  const approved = new Set<string>();
  const linked = new Set<string>();
  const submissions: RecoveryIntent[] = [];
  const flags = { stale: false, changed: false, timeout: false, pending: false };
  const read = ({ postId }: { postId: string }) => ({
    state: linked.has(postId) ? 'linked' : 'unlinked', assetId: linked.has(postId) ? postId : null,
    ingestionId: 'receipt', postId, sha256: flags.changed && approved.has(postId) ? 'changed' : 'original',
    assetRevision: 1, generation: 2, transferApproved: approved.has(postId), analysisReady: true, snapshot: null,
  });
  const args = [{
    getSnapshot: () => ({ items, paused: false }),
    subscribe(fn: () => void) { watchers.add(fn); return () => watchers.delete(fn); },
  }, {
    async getNativeMediaLink(ref: { postId: string }) { return read(ref); },
    async linkNativeMedia(ref: { postId: string }) { linked.add(ref.postId); calls.push('link'); return read(ref); },
    async setNativeTransferApproval(ref: { postId: string }) { approved.add(ref.postId); calls.push('approve'); },
  }, {
    async verifyCoreProfile() { if (flags.stale) throw Error(); return profile; },
    pending() { return flags.pending ? {} : null; },
    async processing(assetId: string) { return { assetId, generation: 2, revision: 1, storage: 'stored', busy: false,
      coreProfileApply: true, coreProfileTargets: ['vision'], stages: [] }; },
    async submit(intent: RecoveryIntent) {
      submissions.push(intent);
      calls.push('submit');
      if (flags.timeout) throw Error();
      return { id: 'job' };
    },
  }, {
    async getRevision() { return { kind: 'profile', resourceId: 9, id: 10, settings: {}, bindings: [{ role: 'vision' }] }; },
  }] as unknown as ConstructorParameters<typeof CoreAnalysisBatch>;
  const batch = new CoreAnalysisBatch(...args);
  return { batch, flags, calls, submissions, publish(item: QueueItem) { items = [item]; for (const fn of watchers) fn(); } };
}

test('only exact drafts with both consents start, then await an exact published receipt before approval or paid work', async () => {
  const f = fixture();
  const never = () => assert.fail('must not upload');
  assert.equal(f.batch.start({ ...plan, transfer: false }, never), false);
  assert.equal(f.batch.start({ ...plan, run: false }, never), false);
  assert.equal(f.batch.start({ ...plan, input: { drafts: ['other'] } }, never), false);
  assert.equal(f.batch.start(plan, () => false), false);
  assert.ok(f.batch.start(plan, () => true));
  assert.equal(f.batch.start(plan, never), false);
  await tick();
  assert.deepEqual(f.calls, []);
  f.publish(stored);
  f.publish(stored);
  await tick();
  assert.deepEqual(f.calls, ['link', 'approve', 'submit']);
  assert.equal(f.batch.getSnapshot().rows[0]?.job, 'job');
  assert.deepEqual(f.submissions[0]?.coreProfile, profile);
  assert.equal(f.batch.getSnapshot().running, false);
});
test('failed receipt, source replacement, missing target, pending request or stale pin never dispatches', async () => {
  for (const flag of ['changed', 'stale', 'pending', 'receipt', 'target', 'failed'] as const) {
    const f = fixture();
    if (flag === 'changed' || flag === 'stale' || flag === 'pending') f.flags[flag] = true;
    f.batch.start({ ...plan, capability: flag === 'target' ? 'embed_image' : 'vision' }, () => true);
    f.publish(flag === 'receipt' ? { ...stored, ingestionId: 'other' } : flag === 'failed' ? { ...draft, transfer: 'transfer_failed' } : stored);
    await tick();
    assert.equal(f.submissions.length, 0);
    assert.equal(f.batch.getSnapshot().rows[0]?.state, 'skipped');
    if (flag !== 'changed') assert.equal(f.calls.includes('approve'), false);
  }
});
test('batch selection is bounded and unique, preserves uncertain submissions and never replays them on queue updates', async () => {
  assert.deepEqual(parsePostIds('1, 2，3\n4'), ['1','2','3','4']);
  for (const s of ['4,4', '01', '-2', '9007199254740992', Array.from({ length: 101 }, (_, i) => i + 1).join(',')])
    assert.deepEqual(parsePostIds(s), []);
  const f = fixture();
  f.flags.timeout = true;
  assert.ok(f.batch.start({ ...plan, input: { posts: ['2', '3', '4'] } }));
  await tick();
  f.publish(stored);
  await tick();
  assert.equal(new Set(f.submissions.map(i => i.key)).size, 3);
  assert.equal(f.submissions.length, 3);
  assert.ok(f.batch.getSnapshot().rows.every(r => r.state === 'unknown'));
});
test('stop or identity change cancels checks and drops waiting drafts without transferring anything', async () => {
  const f = fixture();
  f.batch.start(plan, () => true);
  f.batch.stop();
  f.publish(stored);
  assert.equal(f.batch.getSnapshot().rows[0]?.state, 'skipped');
  f.batch.start({ ...plan, input: { posts: ['7'] } });
  f.batch.clearSession();
  await tick();
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.batch.getSnapshot().rows, []);
});

test('published storage receipt drives the real queue, native link, approval and exact Profile-apply clients in order', async () => {
  const asset = '10000000-0000-4000-8000-000000000001';
  const job = '10000000-0000-4000-8000-000000000002';
  const ingestionId = '10000000-0000-4000-8000-000000000003';
  const source = { post_id: 7, schema_version: 1, media_revision: 1, file_size: 5, ingestion_id: ingestionId,
    sha256: 'a'.repeat(64), content_type: 'image/png' };
  const linkPath = '/v1/core/posts/7/asset-link';
  const assetPath = '/v1/assets/' + asset;
  const writes: string[] = [];
  let linked = false;
  let approved = false;
  const link = () => linked ? { source, state: 'linked', asset_id: asset, asset_revision: 1, generation: 2,
    analysis_ready: true, transfer_approved: approved } : { source, state: 'unlinked', analysis_ready: false };
  const http: WritableJsonClient = {
    async get(path) {
      if (path === '/core/v1/resources/9/resolution') return { resource_id: 9, revision_id: 10, kind: 'profile' };
      if (path === '/core/v1/resources/9/revisions/10') return { id: 10, resource_id: 9, kind: 'profile',
        bindings: [{ role: 'vision', model_revision_id: 4 }], settings: { workflow_contract: 'analysis' } };
      if (path === linkPath) return link();
      if (path === assetPath + '/processing') return { asset_id: asset, asset_revision: 1, generation: 2, storage_state: 'stored',
        busy: false, core_profile_apply: true, core_profile_targets: approved ? ['vision'] : [], stages: [] };
      assert.fail(path);
    },
    async post(path, body, ctx, options) {
      writes.push(path);
      assert.ok(ctx?.signal && !ctx.signal.aborted);
      if (path === linkPath) { linked = true; return link(); }
      if (path === assetPath + '/transfer-approval') {
        approved = true;
        return { asset_id: asset, scope: 'external_model', active: true };
      }
      assert.equal(path, assetPath + '/profile-apply');
      assert.deepEqual(body, { core_resource_id: 9, core_revision_id: 10, capability: 'vision',
        expected_asset_revision: 1, expected_generation: 2 });
      assert.ok(options?.idempotencyKey);
      return { id: job, asset: { id: asset, revision: 1 }, plan_version: 'p2-reprocess-vision-v1',
        state: 'pending', last_event_seq: 1, steps: [] };
    },
    async patch() { assert.fail(); }, async delete() { assert.fail(); },
  };
  const queue = new LiveUploadQueue(parseUploadConfig({ enabled: true, maxConcurrent: 1, maxQueueItems: 4,
    maxFilesPerBatch: 2, maxFileBytes: 1024, allowedExtensions: ['.png'] }), {
    admission: 'core-storage-only',
    async submit(intent) {
      assert.equal(intent.externalTransferApproved, false);
      writes.push('upload');
      return { ingestionId, idempotencyKey: intent.idempotencyKey, assetId: '7', resolvedAssetId: '7',
        revision: 1, jobId: '', plan: 'core-direct-ingestion', state: 'published', storageState: 'published', externalTransfer: null };
    },
    async lookupReceipt() { assert.fail(); }, async listReceipts() { assert.fail(); },
  });
  const registry = createLiveCoreRegistryAPI(http);
  const batch = new CoreAnalysisBatch(queue, createCoreLibraryAPI(http), createRecoveryAPI(http, registry), registry);
  const selection = { analyze: false, tags: '', source: '', plan: 'p1-storage-v2' as const };
  try {
    queue.add([new File(['image'], 'example.png', { type: 'image/png' })], selection);
    const drafts = queue.getSnapshot().items.map(i => i.id);
    assert.ok(batch.start({ ...plan, input: { drafts } }, () => queue.confirm(drafts, selection, null, false).confirmed === 1));
    await tick();
    assert.deepEqual(writes, ['upload', linkPath, assetPath + '/transfer-approval', assetPath + '/profile-apply']);
    assert.equal(batch.getSnapshot().rows[0]?.job, job);
  } finally {
    batch.clearSession();
    queue.dispose();
  }
});
