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

test('canceling an active transfer reconciles a late receipt without resubmission', async () => {
  let submits = 0, cancels = 0, lookupKey = '';
  let settle: ((receipt: UploadReceipt) => void) | undefined;
  let jobState = 'running';
  const api: UploadAPI = {
    submit: (intent) => { submits++; return new Promise(resolve => { settle = resolve; lookupKey = intent.idempotencyKey; }); },
    lookupReceipt: async key => ({ ...receipt, idempotencyKey: key }),
    listReceipts: async () => ({items:[],nextCursor:null,total:null}),
  };
  const job = () => ({id: receipt.jobId, assetId: receipt.assetId, plan: receipt.plan, state: jobState, cursor: '2', post: null, storageState: null, securityState: null, aiState: null});
  const queue = new LiveUploadQueue(config,api,async()=>job(),{available:()=>true,request:async()=>{cancels++;jobState='cancel_requested';return {kind:'confirmed',value:job()};}});
  try {
    queue.add([file()],meta); queue.confirm(drafts(queue),meta,null,false);
    const id = queue.getSnapshot().items[0]!.id;
    queue.cancel(id);
    queue.add([file()],meta); queue.start();
    assert.equal(submits,1);
    settle?.({...receipt,idempotencyKey:lookupKey}); await tick(); await tick();
    assert.equal(cancels,1);
    assert.equal(queue.getSnapshot().items[0]?.acceptance,'staged');
    assert.equal(queue.getSnapshot().items[1]?.transfer,'awaiting_confirmation');
    queue.retry(id);queue.cancel(id);await tick();
    assert.equal(submits,1);assert.equal(cancels,1);
  } finally {queue.dispose();}
});
test('unknown canceled receipt is read-only and cannot be cleared or retried', async () => {
  let submits=0,lookups=0;
  const api:UploadAPI={submit:async()=>{submits++;throw new AppError('acceptance_unknown','unknown');},lookupReceipt:async()=>{lookups++;return null;},listReceipts:async()=>({items:[],nextCursor:null,total:null})};
  const q=new LiveUploadQueue(config,api);
  try{
    q.add([file()],meta);q.confirm(drafts(q),meta,null,false);await tick();
    const id=q.getSnapshot().items[0]!.id;q.cancel(id);await tick();
    assert.equal(q.getSnapshot().items[0]?.cancellation,'receipt_unknown');
    q.retry(id);q.clearInactive();q.remove(id);q.recheckCancellation(id);await tick();
    assert.equal(submits,1);assert.equal(lookups,2);assert.equal(q.getSnapshot().items.length,1);
  }finally{q.dispose();}
});

test('definitive upload failures can be dismissed individually or cleared without sending another request', async()=>{
  let submits=0,lookups=0;
  const api:UploadAPI={submit:async()=>{submits++;throw new AppError('forbidden','definitive rejection');},lookupReceipt:async()=>{lookups++;return null;},listReceipts:async()=>({items:[],nextCursor:null,total:null})};
  const q=new LiveUploadQueue(config,api);
  try{
    q.add([file(),file()],meta);q.confirm(drafts(q),meta,null,false);await tick();
    const [first,second]=q.getSnapshot().items;assert.ok(first&&second);
    assert.equal(first.transfer,'transfer_failed');assert.equal(first.acceptance,'not_accepted');
    assert.equal(second.transfer,'transfer_failed');assert.equal(second.acceptance,'not_accepted');
    q.add([file()],meta);
    const draft=drafts(q)[0];assert.ok(draft);
    q.remove(first.id);q.retry(first.id);q.start();
    assert.equal(q.getSnapshot().items.some(i=>i.id===first.id),false);
    q.clearInactive();
    assert.deepEqual(q.getSnapshot().items.map(i=>i.id),[draft]);
    assert.equal(submits,2);assert.equal(lookups,0);
  }finally{q.dispose();}
});
test('unknown acceptance stays visible even when bulk-clearing definitive failures',async()=>{
  let submits=0,lookups=0;
  const api:UploadAPI={submit:async()=>{submits++;throw new AppError(submits===1?'acceptance_unknown':'validation','fixture failure');},lookupReceipt:async()=>{lookups++;return null;},listReceipts:async()=>({items:[],nextCursor:null,total:null})};
  const q=new LiveUploadQueue(config,api);
  try{
    q.add([file(),file()],meta);q.confirm(drafts(q),meta,null,false);await tick();
    const uncertain=q.getSnapshot().items[0];assert.ok(uncertain);assert.equal(uncertain.acceptance,'acceptance_unknown');
    q.remove(uncertain.id);q.clearInactive();
    assert.deepEqual(q.getSnapshot().items.map(i=>i.id),[uncertain.id]);
    assert.equal(submits,2);assert.equal(lookups,0);
  }finally{q.dispose();}
});

test('Core direct ingestion never accepts an AI plan and reports a published storage receipt honestly', async () => {
  let calls = 0;
  const api: UploadAPI = {
    admission: 'core-storage-only',
    submit: async intent => {
      calls++;
      assert.equal(intent.plan, 'p1-storage-v2');
      assert.equal(intent.externalTransferApproved, false);
      return { ...receipt, idempotencyKey: intent.idempotencyKey, jobId: '', plan: 'core-direct-ingestion', state: 'published', storageState: 'published' };
    },
    lookupReceipt: async () => null,
    listReceipts: async () => ({ items: [], nextCursor: null, total: null }),
  };
  const queue = new LiveUploadQueue(config, api);
  try {
    queue.add([file()], ai);
    assert.equal(queue.confirm(drafts(queue), { ...ai, externalTransferApproved: true }, catalog, true).reason, 'plan_required');
    assert.equal(drafts(queue).length, 1);
    assert.equal(calls, 0);
    assert.equal(queue.confirm(drafts(queue), meta, catalog, true).confirmed, 1);
    await tick();
    const item = queue.getSnapshot().items[0];
    assert.equal(calls, 1);
    assert.equal(item?.ingestion, 'stored');
    assert.equal(item?.security, 'passed');
    assert.equal(item?.ai, 'disabled');
    assert.equal(item?.jobId, '');
  } finally { queue.dispose(); }
});
