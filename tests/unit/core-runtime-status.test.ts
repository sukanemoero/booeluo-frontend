import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyGatewayRoute,bodyPolicy } from '../../scripts/gateway-policy.ts';
import { createLiveCoreRegistryAPI,mapCoreRuntimeStatus } from '../../src/features/core-registry/index.ts';

const root='/v1/core/resources/7/revisions/9/';
const fixture={resource_id:7,revision_id:9,kind:'connection',checked_at:'2026-12-28T00:00:00Z',connection_count:1,
  registry:'valid',adapter:'compatible',destination:'allowed',credential:'metadata_available',budget:'configured',
  transport_probe:'not_probed',observation:{state:'not_observed'}};
test('runtime diagnostics only allow exact bounded empty requests',()=>{
  for(const [method,op] of [['GET','runtime-status'],['POST','runtime-probe']] as const){
    const route=classifyGatewayRoute(method,root+op);
    assert.ok(route);assert.equal(route.body,'none');assert.equal(bodyPolicy(route,{},'').ok,true);
    assert.equal(bodyPolicy(route,{'content-length':'1'},'').ok,false);
    assert.equal(bodyPolicy(route,{},'endpoint=attacker').ok,false);
  }
  assert.equal(classifyGatewayRoute('POST',root+'runtime-status'),null);
  assert.equal(classifyGatewayRoute('GET',root+'runtime-probe'),null);
  assert.equal(classifyGatewayRoute('POST','/v1/core/resources/0/revisions/9/runtime-probe'),null);
});
test('runtime results preserve pinned identity and do not invent healthy model evidence',async()=>{
  assert.equal(mapCoreRuntimeStatus(fixture,7,9).observation.state,'not_observed');
  assert.throws(()=>mapCoreRuntimeStatus(fixture,7,10));
  assert.throws(()=>mapCoreRuntimeStatus({...fixture,adapter:'healthy'},7,9));
  assert.throws(()=>mapCoreRuntimeStatus({...fixture,observation:{state:'succeeded'}},7,9));
  let reads=0,probes=0;
  const api=createLiveCoreRegistryAPI({
    async get(path){reads++;assert.equal(path,root+'runtime-status');return fixture;},
    async post(path,body){probes++;assert.equal(path,root+'runtime-probe');assert.equal(body,undefined);return {...fixture,transport_probe:'not_operator_approved'};},
    async patch(){throw new Error('unexpected patch');},
    async delete(){throw new Error('unexpected delete');}
  });
  assert.equal((await api.getRuntimeStatus!(7,9)).transportProbe,'not_probed');
  assert.equal(probes,0);
  assert.equal((await api.probeRuntimeTransport!(7,9)).transportProbe,'not_operator_approved');
  assert.equal(reads,1);assert.equal(probes,1);
});
