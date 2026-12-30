import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyGatewayRoute,bodyPolicy } from '../../scripts/gateway-policy.ts';
import { createLiveCoreRegistryAPI,mapCoreRuntimeStatus } from '../../src/features/core-registry/index.ts';

import { AppError } from '../../src/core/errors.ts';
import { RuntimeMonitor } from '../../src/features/ai-providers/runtime-monitor.ts';
import type { CoreRuntimeStatus } from '../../src/features/core-registry/index.ts';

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

const target = { kind: 'connection', id: 7, revision: 9 } as const;
const status = mapCoreRuntimeStatus(fixture, 7, 9);
const flush = () => new Promise<void>(resolve => setImmediate(resolve));

test('visible callers share exact revision checks, with two reads at most and no background probes', async () => {
  const pending: { id: number; signal: AbortSignal; finish: () => void }[] = [];
  const monitor = new RuntimeMonitor((id, revision, context) => new Promise<CoreRuntimeStatus>(resolve => {
    pending.push({ id, signal: context!.signal!, finish: () => resolve({ ...status, resourceId: id, revisionId: revision }) });
  }));
  const stop = monitor.watch(target, () => {});
  const second = monitor.watch(target, () => {});
  const stopOther = monitor.watch({ ...target, id: 8 }, () => {});
  const stopLast = monitor.watch({ ...target, id: 9 }, () => {});
  assert.equal(pending.length, 0);
  monitor.setVisible(true);
  assert.deepEqual(pending.map(p => p.id), [7, 8]);
  stop();
  assert.equal(pending[0]!.signal.aborted, false);
  pending[0]!.finish();
  await flush();
  assert.deepEqual(pending.map(p => p.id), [7, 8, 9]);
  second();
  const detail = monitor.watch(target, () => {});
  assert.equal(monitor.snapshot(target).data?.revisionId, 9);
  assert.equal(pending.length, 3);
  stopOther();
  assert.ok(pending[1]!.signal.aborted);
  monitor.setVisible(false);
  assert.ok(pending[2]!.signal.aborted);
  pending[1]!.finish();
  pending[2]!.finish();
  await flush();
  assert.equal(monitor.snapshot(target).data, null);
  assert.equal(monitor.snapshot({ ...target, id: 9 }).data, null);
  detail();
  stopLast();
});

test('passive refresh expires transient observations, backs off and drops revoked access immediately', async () => {
  let now = 0, calls = 0;
  let fault: AppError | null = null;
  const monitor = new RuntimeMonitor(async () => {
    calls++;
    if (fault) throw fault;
    return status;
  }, () => now);
  monitor.setVisible(true);
  const stop = monitor.watch(target, () => {});
  await flush();
  now = 29_999;
  monitor.tick();
  assert.equal(calls, 1);
  fault = new AppError('rate_limited', 'busy');
  now++;
  monitor.tick();
  await flush();
  assert.equal(monitor.snapshot(target).error?.code, 'rate_limited');
  assert.equal(monitor.snapshot(target).data, status);
  now = 60_000;
  monitor.tick();
  assert.equal(monitor.snapshot(target).data, null);
  assert.equal(calls, 2);
  fault = null;
  now = 90_000;
  monitor.tick();
  await flush();
  assert.equal(monitor.snapshot(target).data, status);
  fault = new AppError('forbidden', 'denied');
  monitor.refresh(target);
  await flush();
  assert.equal(monitor.snapshot(target).data, null);
  now += 180_000;
  monitor.tick();
  assert.equal(calls, 4);
  stop();
});

test('a different revision or wrong resource kind cannot populate the requested row', async () => {
  const monitor = new RuntimeMonitor(async () => status);
  monitor.setVisible(true);
  for (const other of [{ ...target, revision: 10 }, { ...target, kind: 'profile' as const }]) {
    const stop = monitor.watch(other, () => {});
    await flush();
    assert.equal(monitor.snapshot(other).error?.code, 'conflict');
    assert.equal(monitor.snapshot(other).data, null);
    stop();
  }
});
