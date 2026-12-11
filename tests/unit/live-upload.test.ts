import test from 'node:test';
import assert from 'node:assert/strict';
import { LiveUploadQueue } from '../../src/features/upload/index.ts';
import type { UploadAPI, UploadReceipt, UploadIntent } from '../../src/features/upload/index.ts';
import { AppError } from '../../src/core/errors.ts';
import type { UploadPlanCatalog } from '../../src/core/upload-plans.ts';
const config = { enabled: true, maxConcurrent: 1, maxFilesPerBatch: 10, maxQueueItems: 20, maxFileBytes: 16777216, allowedExtensions: ['.png'] };
const meta = { tags: '', source: '', analyze: false };
const ai = { ...meta, analyze: true, plan: 'p2-semantic-v6' as const };
const catalog: UploadPlanCatalog = { enabled: true, defaultPlan: null, plans: [
  { version: 'p1-storage-v2', ai: false, available: true, reason: '' },
  { version: 'p2-semantic-v6', ai: true, available: true, reason: '' },
] };
const receipt: UploadReceipt = { idempotencyKey: 'fixture', jobId: '11111111-1111-4111-8111-111111111111', assetId: '22222222-2222-4222-8222-222222222222', revision: 1, plan: 'p1-storage-v2', state: 'queued', storageState: null, externalTransfer: null };
const file = () => new File(['synthetic'], 'fixture.png', { type: 'image/png' });
const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const drafts = (q: LiveUploadQueue) => q.getSnapshot().items.filter(i => i.transfer === 'awaiting_confirmation').map(i => i.id);
test('drafts never dispatch, approval is batch-scoped and intent is immutable', async () => {
  const intents: UploadIntent[] = [];
  const resolvers: Array<() => void> = [];
  const api: UploadAPI = { submit: (intent) => { intents.push(intent); return new Promise(resolve => resolvers.push(() => resolve({ ...receipt, plan: intent.plan, idempotencyKey: intent.idempotencyKey }))); }, lookupReceipt: async () => null, listReceipts: async () => ({ items: [], total: null, nextCursor: null }) };
  const queue = new LiveUploadQueue(config, api);
  try {
    queue.add([file(), file()], ai); queue.start();
    assert.equal(intents.length, 0);
    assert.equal(queue.confirm(drafts(queue), ai, catalog, true).reason, 'approval_required');
    assert.equal(drafts(queue).length, 2);
    assert.equal(queue.confirm(drafts(queue), { ...ai, externalTransferApproved: true, writebackOptOut: true }, catalog, true).confirmed, 2);
    assert.equal(intents.length, 1);
    queue.add([file()], ai);
    queue.setPaused(true); queue.setPaused(false);
    assert.equal(drafts(queue).length, 1);
    resolvers[0]?.(); await tick();
    assert.equal(intents.length, 2);
    assert.equal(intents[1]?.writebackOptOut, true);
    assert.equal(intents[1]?.externalTransferApproved, true);
    resolvers[1]?.(); await tick();
    assert.equal(intents.length, 2);
    assert.equal(queue.getSnapshot().items[0]?.acceptance, 'staged');
    assert.equal(queue.getSnapshot().items[0]?.security, 'unknown');
    assert.equal(queue.confirm(drafts(queue), ai, catalog, true).reason, 'approval_required');
    const old = drafts(queue);
    queue.add([file()], meta);
    assert.equal(queue.confirm(old, meta, catalog, true).reason, 'selection_changed');
    assert.equal(intents.length, 2);
    assert.equal(queue.confirm(drafts(queue), meta, catalog, true).confirmed, 2);
    assert.equal(intents[2]?.plan, 'p1-storage-v2');
    assert.equal(intents[2]?.externalTransferApproved, false);
  } finally { queue.dispose(); }
});
test('ambiguous upload first looks up receipt and does not re-send when accepted', async () => {
  let submits = 0, lookups = 0;
  const api: UploadAPI = { submit: async () => { submits++; throw new AppError('acceptance_unknown', 'unknown'); }, lookupReceipt: async () => { lookups++; return receipt; }, listReceipts: async () => ({ items: [], total: null, nextCursor: null }) };
  const queue = new LiveUploadQueue(config, api);
  try {
    queue.add([file()], meta); queue.confirm(drafts(queue), meta, null, false); await tick();
    const item = queue.getSnapshot().items[0]; assert.ok(item); assert.equal(item.acceptance, 'acceptance_unknown');
    queue.retry(item.id); await tick();
    assert.equal(submits, 1); assert.equal(lookups, 1); assert.equal(queue.getSnapshot().items[0]?.acceptance, 'staged');
  } finally { queue.dispose(); }
});
