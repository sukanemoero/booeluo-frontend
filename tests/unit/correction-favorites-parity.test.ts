import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyGatewayRoute,bodyPolicy } from '../../scripts/gateway-policy.ts';
import { createFavoritedByAPI } from '../../src/features/library/favorited-by.ts';
const id='11111111-1111-1111-1111-111111111111';
test('human evidence writes require admin, snapshot rebuild opts out of writeback',()=>{
  assert.equal(classifyGatewayRoute('POST','/v1/assets/'+id+'/observations')?.access,'admin');
  const route=classifyGatewayRoute('POST','/v1/assets/'+id+'/snapshot/rebuild');assert.ok(route);assert.equal(route.access,'admin');assert.equal(bodyPolicy(route,{},'revision=1&writeback=false').ok,true);assert.equal(bodyPolicy(route,{},'revision=1&writeback=true').ok,false);assert.equal(bodyPolicy(route,{},'revision=0&writeback=false').ok,false);assert.equal(bodyPolicy(route,{'content-length':'2'},'revision=1&writeback=false').ok,false);
});
test('post favorited-by remains read-only and validates current instance',async()=>{
  let calls=0;const api=createFavoritedByAPI({get:async path=>{calls++;return path.endsWith('/favorites')?{post_id:1,users:['local-fixture'],truncated:false}:{id:1,instance_id:'local',status:'active'};}});
  await assert.rejects(api.read({instanceId:'other',postId:'1'}));assert.equal(calls,1);
  assert.deepEqual(await api.read({instanceId:'local',postId:'1'}),{users:['local-fixture'],truncated:false});
  assert.equal(classifyGatewayRoute('GET','/v1/booru/posts/1/favorites')?.access,'client');
  assert.equal(classifyGatewayRoute('POST','/v1/booru/posts/1/favorites'),null);
});
