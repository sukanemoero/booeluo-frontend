import test from 'node:test';
import assert from 'node:assert/strict';
import { bodyPolicy,classifyGatewayRoute } from '../../scripts/gateway-policy.ts';
import { createLiveAtlasAPI } from '../../src/features/atlas/live.ts';
import { createLiveGraphAPI } from '../../src/features/graph/live.ts';
import type { JsonClient } from '../../src/infrastructure/http/client.ts';
const id='11111111-1111-1111-1111-111111111111';
function client(writable:boolean) {
  const calls:string[]=[];
  const http:JsonClient={get:async path=>path==='/v1/frontend/diagnostics'?{admin_writes_enabled:writable}:{spaces:[{id:'space',members:[{input_scopes:['full']}]}]},
    post:async(path)=>{calls.push(path);return path==='/v1/atlas/projections'?{id,space_id:'space',algorithm:'pca2d.v1',status:'insufficient_data',hidden_points:0,min_points:3,points:[]}:{generation_id:id,edge_count:9};}};
  return {http,calls};
}
test('knowledge routes have bounded admin writes',()=>{
  for(const path of ['/v1/atlas/projections','/v1/graph/similarity/rebuild']){
    const route=classifyGatewayRoute('POST',path);assert.ok(route);assert.equal(route.access,'admin');assert.equal(bodyPolicy(route,{'content-length':'2049','content-type':'application/json'},'').ok,false);assert.equal(bodyPolicy(route,{'content-length':'2','content-type':'application/json'},'unknown=1').ok,false);assert.equal(classifyGatewayRoute('POST',path+'/extra'),null);
  }
});
test('knowledge mutations require explicit local opt-in and registered space',async()=>{
  const denied=client(false);await assert.rejects(createLiveAtlasAPI(denied.http).createProjection({spaceId:'space'}));await assert.rejects(createLiveGraphAPI(denied.http).rebuildSimilarity('space',10));assert.equal(denied.calls.length,0);
  const allowed=client(true),atlas=createLiveAtlasAPI(allowed.http),graph=createLiveGraphAPI(allowed.http);
  await assert.rejects(atlas.createProjection({spaceId:'unknown'}));await assert.rejects(atlas.createProjection({spaceId:'space',scopes:['region']}));await assert.rejects(graph.rebuildSimilarity('space',51));assert.equal(allowed.calls.length,0);
  const p=await atlas.createProjection({spaceId:'space',scopes:['full']});assert.equal(p.kind,'confirmed');if(p.kind==='confirmed')assert.equal(p.value.status,'insufficient_data');
  assert.equal((await graph.rebuildSimilarity('space',10)).kind,'confirmed');
});
