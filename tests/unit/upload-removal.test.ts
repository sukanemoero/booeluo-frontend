import test from 'node:test';
import assert from 'node:assert/strict';
import { canClearQueueItem, queueRemovalReason } from '../../src/features/upload/removal-policy.ts';
import type { QueueItem } from '../../src/features/upload/queue-model.ts';

const row: QueueItem = {
  id:'local-1',idempotencyKey:'fixture',name:'fixture.png',size:12,
  transfer:'transfer_failed',acceptance:'not_accepted',security:'unknown',ingestion:'unknown',ai:'unknown',
  reason:'request_failed',tags:'',source:'',
};
test('definitive local failures and rejections support removal and bulk clear',()=>{
  for(const transfer of ['transfer_failed','blocked','client_rejected','canceled'] as const){
    const item={...row,transfer};
    assert.equal(queueRemovalReason(item),null);assert.equal(canClearQueueItem(item),true);
  }
});
test('drafts and undispatched local work can be removed but never bulk-cleared',()=>{
  for(const transfer of ['awaiting_confirmation','local_queued','paused'] as const){
    const item={...row,transfer};
    assert.equal(queueRemovalReason(item),null);assert.equal(canClearQueueItem(item),false);
  }
});
test('unknown acceptance, unresolved storage, cancellation and transfer block removal',()=>{
  const unsafe: QueueItem[]=[
    {...row,acceptance:'acceptance_unknown'},
    {...row,ingestion:'needs_reconciliation'},
    {...row,storageUncertain:true},
    {...row,cancellation:'receipt_unknown'},
    {...row,cancellation:'job_pending'},
    {...row,transfer:'transferring'},
  ];
  for(const item of unsafe){assert.ok(queueRemovalReason(item));assert.equal(canClearQueueItem(item),false);}
});
test('accepted jobs require a settled terminal state',()=>{
  const accepted: QueueItem={...row,transfer:'transferred',acceptance:'staged'};
  for(const state of ['queued','running','cancel_requested']){
    const item={...accepted,jobState:state};
    assert.ok(queueRemovalReason(item));assert.equal(canClearQueueItem(item),false);
  }
  assert.ok(queueRemovalReason(accepted));
  for(const state of ['succeeded','failed','canceled','superseded']){
    const item={...accepted,jobState:state};
    assert.equal(queueRemovalReason(item),null);assert.equal(canClearQueueItem(item),true);
    assert.ok(queueRemovalReason({...item,storageUncertain:true}));
  }
});
