import test from 'node:test';
import assert from 'node:assert/strict';
import { bodyPolicy, classifyGatewayRoute, isLocalRequest } from '../../scripts/gateway-policy.ts';
import { DeletionController, deletionVisibility, validDeletionReason, type DeletionTarget } from '../../src/features/library/deletion.ts';
import { mapBooruPost } from '../../src/features/library/live.ts';
import type { WritableJsonClient } from '../../src/infrastructure/http/client.ts';

const id='00000000-0000-4000-8000-000000000012';
const raw={instance_id:'fixture',id:12,tags:[],rating:'s',width:1,height:1,status:'active',processing:{asset_id:id,revision:1},edit:{delete:{supported:true}}};
const target:DeletionTarget={ref:{instanceId:'fixture',postId:'12'},asset:{assetId:id,contentRevision:'1',generation:null}};

test('only reviewed soft delete and intent routes; reason and same-origin checks',()=>{
  const route=classifyGatewayRoute('DELETE','/v1/booru/posts/12');
  assert.equal(route?.operation,'post-soft-delete');
  assert.ok(route);
  assert.equal(bodyPolicy(route,{},'reason=fixture').ok,true);
  for(const q of ['', 'reason=', 'reason=x&reason=y','reason=x&hard=true','reason=%0A','reason='+encodeURIComponent('界'.repeat(67))])
    assert.equal(bodyPolicy(route,{},q).ok,false);
  assert.equal(bodyPolicy(route,{'content-length':'1'},'reason=x').ok,false);
  assert.equal(classifyGatewayRoute('POST','/v1/assets/'+id+'/deletion-intent')?.operation,'deletion-intent');
  assert.equal(classifyGatewayRoute('DELETE','/v1/assets/'+id),null);
  assert.equal(classifyGatewayRoute('DELETE','/v1/assets/'+id+'/deletion-intent'),null);
  assert.equal(classifyGatewayRoute('POST','/v1/assets/'+id+'/lifecycle/confirm-deletion'),null);
  assert.equal(isLocalRequest({host:'127.0.0.1:3000'},3000,'DELETE'),false);
  assert.equal(validDeletionReason('界'.repeat(66)),true);
  assert.equal(validDeletionReason('界'.repeat(67)),false);
});
function fixture(supported:boolean, ambiguous=false){
  const mutations:string[]=[];
  let deleted=false;
  const post=()=>mapBooruPost({...raw,status:deleted?'deleted':'active',edit:{delete:{supported}}});
  const http:WritableJsonClient={
    async get(){return {admin_writes_enabled:true};},
    async post(path){mutations.push(path);return {};},
    async patch(){throw new Error('unexpected patch');},
    async delete(path){mutations.push(path);if(ambiguous)throw new Error('lost response');deleted=true;return {...raw,status:'deleted'};}
  };
  const controller=new DeletionController(http,{getPost:async()=>post()},()=>true);
  return {controller,mutations,observeDeleted:()=>{deleted=true;}};
}
test('unsupported capability causes zero mutation; invalid reason is not dispatched',async()=>{
  const f=fixture(false);
  try{
    await f.controller.request(target,'fixture');
    assert.deepEqual(f.mutations,[]);
    assert.equal(f.controller.getSnapshot()['fixture:12']?.phase,'rejected');
    await f.controller.request(target,'');
    assert.deepEqual(f.mutations,[]);
  }finally{f.controller.dispose();}
});
test('bound asset intent precedes soft delete and confirmed readback filters both identities',async()=>{
  const f=fixture(true);
  try{
    await f.controller.request(target,'fixture');
    assert.deepEqual(f.mutations,['/v1/assets/'+id+'/deletion-intent','/v1/booru/posts/12']);
    assert.equal(deletionVisibility(f.controller.getSnapshot(),target.ref,null),'deleted');
    assert.equal(deletionVisibility(f.controller.getSnapshot(),null,id),'deleted');
  }finally{f.controller.dispose();}
});
test('ambiguous delete locks retries until readback; never repeats a write',async()=>{
  const f=fixture(true,true);
  try{
    await f.controller.request(target,'fixture');
    assert.equal(deletionVisibility(f.controller.getSnapshot(),target.ref,id),'blocked');
    await f.controller.request(target,'fixture');
    await f.controller.reconcile(target);
    assert.equal(f.mutations.length,2);
    f.observeDeleted();
    await f.controller.reconcile(target);
    assert.equal(deletionVisibility(f.controller.getSnapshot(),target.ref,id),'deleted');
    assert.equal(f.mutations.length,2);
  }finally{f.controller.dispose();}
});
