import test from 'node:test';
import assert from 'node:assert/strict';
import { bodyPolicy,classifyGatewayRoute } from '../../scripts/gateway-policy.ts';
import { createLiveReviewAPI } from '../../src/features/review/live.ts';
import { canReconcileStorage,canRefreshMetadata } from '../../src/features/jobs/maintenance.ts';
import type { Job } from '../../src/features/jobs/contract.ts';
import type { JsonClient } from '../../src/infrastructure/http/client.ts';
const id='11111111-1111-1111-1111-111111111111',other='22222222-2222-2222-2222-222222222222';
test('recovery and entity routes have narrow credential scope',()=>{
  for(const path of ['/v1/review/entities/merge','/v1/review/entities/'+id+'/split','/v1/jobs/'+id+'/storage/reconcile']){
    const route=classifyGatewayRoute('POST',path);assert.ok(route);assert.equal(route.access,'admin');assert.equal(bodyPolicy(route,{'content-length':'2049','content-type':'application/json'},'').ok,false);assert.equal(classifyGatewayRoute('POST',path+'/extra'),null);
  }
  const refresh=classifyGatewayRoute('POST','/v1/jobs/'+id+'/metadata/refresh');assert.ok(refresh);assert.equal(refresh.access,'client');assert.equal(bodyPolicy(refresh,{},'').ok,false);assert.equal(bodyPolicy(refresh,{'idempotency-key':'key'},'').ok,true);assert.equal(bodyPolicy(refresh,{'idempotency-key':'key','content-length':'2'},'').ok,false);
  assert.equal(classifyGatewayRoute('POST','/v1/assets/'+id+'/lifecycle/confirm-deletion'),null);
});
test('entity management cannot bypass admin-write flag',async()=>{
  let writes=0;const http:JsonClient={get:async()=>({admin_writes_enabled:false}),post:async()=>{writes++;return {node_id:other,history_id:id};}};
  const review=createLiveReviewAPI(http);await assert.rejects(review.mergeEntities({from:id,into:other}));await assert.rejects(review.splitEntity(id,{displayName:'name',edgeIds:[other]}));assert.equal(writes,0);
});
test('job recovery remains separate from ordinary retry and canceled jobs',()=>{
  const job={plan:'p1-storage-v2',storageState:'uncertain',state:'failed',steps:[{name:'ingestion',state:'failed'}]} as unknown as Job;
  assert.equal(canReconcileStorage(job),true);assert.equal(canReconcileStorage({...job,state:'canceled'}),false);assert.equal(canReconcileStorage({...job,steps:null}),false);
  assert.equal(canRefreshMetadata(job),false);assert.equal(canRefreshMetadata({...job,storageState:'stored'}),true);assert.equal(canRefreshMetadata({...job,storageState:'stored',plan:'p1-metadata-refresh-v1'}),false);
});
