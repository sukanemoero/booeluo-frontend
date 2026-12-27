import test from 'node:test';
import assert from 'node:assert/strict';
import { createRecoveryAPI, mapProcessing, checkIntent, type RecoveryIntent } from '../../src/features/image-recovery/index.ts';
import { AppError } from '../../src/core/errors.ts';
import { bodyPolicy, classifyGatewayRoute } from '../../scripts/gateway-policy.ts';

const assetId='11111111-1111-4111-8111-111111111111';
const jobId='22222222-2222-4222-8222-222222222222';
const profile={resourceId:7,revisionId:9,name:'Fixture'};
const intent:RecoveryIntent={assetId,revision:1,generation:2,capability:'vision',mode:'reprocess',key:'fixture',coreProfile:profile};

test('profile apply eligibility is independent of legacy global binding',()=>{
  const status=mapProcessing({asset_id:assetId,asset_revision:1,generation:2,storage_state:'stored',busy:false,core_profile_apply:true,core_profile_targets:['vision'],stages:[]});
  assert.equal(checkIntent(status,intent),null);
  assert.notEqual(checkIntent({...status,generation:3},intent),null);
  assert.notEqual(checkIntent({...status,coreProfileTargets:[]},intent),null);
  assert.notEqual(checkIntent({...status,busy:true},intent),null);
});
test('profile apply gateway is a bounded client JSON mutation',()=>{
  const path='/v1/assets/'+assetId+'/profile-apply';
  const route=classifyGatewayRoute('POST',path);
  assert.equal(route?.operation,'profile-apply');assert.ok(route);
  const headers={'content-type':'application/json','content-length':'100','idempotency-key':'fixture'};
  assert.equal(bodyPolicy(route,headers,'').ok,true);
  assert.equal(bodyPolicy(route,headers,'admin=true').ok,false);
  assert.equal(bodyPolicy(route,{...headers,'content-length':'2049'},'').ok,false);
  assert.equal(classifyGatewayRoute('DELETE',path),null);
});
test('new apply verifies exact active revision; unknown acceptance replays unchanged intent',async()=>{
  let resolves=0,posts=0,revisionId=10;
  const api=createRecoveryAPI({
    async get(){return {};},
    async post(path,body,_ctx,opts){
      posts++;
      assert.equal(path,'/v1/assets/'+assetId+'/profile-apply');
      assert.deepEqual(body,{capability:'vision',expected_asset_revision:1,expected_generation:2,core_resource_id:7,core_revision_id:9});
      assert.equal(opts?.idempotencyKey,'fixture');
      if(posts===1)throw new AppError('acceptance_unknown','fixture');
      return {id:jobId,asset:{id:assetId,revision:1},plan_version:'p2-reprocess-vision-v1',state:'pending',last_event_seq:1,steps:[]};
    },
  },{
    async listResources(){return {items:[],next:null};},
    async resolveActive(){resolves++;return {resourceId:7,revisionId,kind:'profile'};},
  });
  await assert.rejects(api.submit(intent),{code:'conflict'});
  assert.equal(posts,0);assert.equal(api.pending(assetId),null);
  revisionId=9;
  await assert.rejects(api.submit(intent),{code:'acceptance_unknown'});
  assert.equal(api.pending(assetId)?.coreProfile?.revisionId,9);
  revisionId=11;
  await assert.rejects(api.submit({...intent,coreProfile:{...profile,revisionId:11}}),{code:'conflict'});
  assert.equal((await api.submit(intent)).id,jobId);
  assert.equal(posts,2);assert.equal(resolves,2);assert.equal(api.pending(assetId),null);
});
