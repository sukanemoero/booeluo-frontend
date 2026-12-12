import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyGatewayRoute,bodyPolicy } from '../../scripts/gateway-policy.ts';
import { mapScan,mapLifecycle,mapWritebackRun,mapWritebackReconcile } from '../../src/features/system/maintenance-model.ts';
const id='11111111-1111-1111-1111-111111111111';
test('maintenance routes remain scoped and bounded',()=>{
  for(const path of ['/v1/lifecycle/scan','/v1/assets/'+id+'/writeback/plan']){const route=classifyGatewayRoute('POST',path);assert.ok(route);assert.equal(route.access,'admin');assert.equal(route.body,'none');assert.equal(bodyPolicy(route,{},'').ok,true);assert.equal(bodyPolicy(route,{'content-length':'2'},'').ok,false);}
  for(const path of ['/v1/writeback/run','/v1/writeback/reconcile']){const route=classifyGatewayRoute('POST',path);assert.ok(route);assert.equal(route.access,'admin');assert.equal(route.body,'json');assert.equal(bodyPolicy(route,{'content-length':'2049','content-type':'application/json'},'').ok,false);}
  const exportRoute=classifyGatewayRoute('GET','/v1/writeback/export');assert.ok(exportRoute);assert.equal(exportRoute.access,'admin');assert.equal(bodyPolicy(exportRoute,{},'format=json&limit=100&state=proposed,approved').ok,true);assert.equal(bodyPolicy(exportRoute,{},'format=csv&limit=100&state=proposed').ok,false);assert.equal(bodyPolicy(exportRoute,{},'format=json&limit=101&state=proposed').ok,false);
  assert.equal(classifyGatewayRoute('POST','/v1/assets/'+id+'/lifecycle/confirm-deletion'),null);
});
test('watchdog aborts and writeback outcomes are not success aliases',()=>{
  assert.equal(mapScan({scan_id:id,state:'aborted_mass_change',batches:1,checked:10,transitions:0,deletions:0,wrapped:false}).state,'aborted_mass_change');
  assert.throws(()=>mapScan({scan_id:id,state:'ok',batches:1,checked:10,transitions:0,deletions:0,wrapped:false}));
  assert.equal(mapLifecycle({by_status:{healthy:2},quarantined:0,open_intents:1,recent_scans:[]}).openIntents,1);
  assert.equal(mapWritebackRun({posts:2,attempts:1,outcomes:{ambiguous:1},stale:0,blocked:0,superseded:0,incidents:1}).outcomes[0]?.key,'ambiguous');
  assert.equal(mapWritebackReconcile({attempts:1,settled:0,unreachable:1,posts_checked:1,external_removals:0,incidents:0}).unreachable,1);
});
