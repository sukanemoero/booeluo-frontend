import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRoute } from '../../src/app/route.ts';
import { isAppPath } from '../../scripts/http-policy.ts';
import { summarizeProcessing,repairStages,makeIntent,checkIntent,hasJobIssues,processingHref,runRepairBatch } from '../../src/features/image-recovery/index.ts';
import type { Processing,ProcessingStage,RecoveryIntent } from '../../src/features/image-recovery/index.ts';
import type { Job } from '../../src/features/jobs/index.ts';
const id='11111111-1111-1111-1111-111111111111',source='22222222-2222-2222-2222-222222222222',step='33333333-3333-3333-3333-333333333333',next='44444444-4444-4444-4444-444444444444';
const action={supported:true,allowed:true,reason:null,affected:['vision']};
function stage(capability='vision',stepId=step,state='failed'):ProcessingStage{return {capability,latest:{jobId:source,stepId,state,jobState:'succeeded',profile:null,attempt:1,maxAttempts:3,errorCode:null,updatedAt:'2026-12-14T00:00:00Z',dueAt:null},result:'missing',resultProfile:null,retry:action,reprocess:action};}
function processing(stages=[stage()]):Processing{return {assetId:id,revision:1,generation:2,storage:'stored',busy:false,blocked:null,stages};}
test('asset processing route is scoped to valid UUID and revision',()=>{
  const href=processingHref(id,1);assert.deepEqual(parseRoute(href),{page:'processing',assetId:id,revision:1});
  assert.equal(isAppPath(href.split('?')[0]!),true);assert.equal(isAppPath('/jobs/asset/invalid'),false);
  for(const rev of ['','0','-1','NaN','2147483648'])assert.equal(parseRoute('/jobs/asset/'+id+'?revision='+rev).page,'not-found');
  assert.deepEqual(parseRoute('/jobs/'+source+'?tab=failures'),{page:'job',jobId:source,tab:'failures'});
});
test('summary reflects partial and latest executions rather than historical failure count',()=>{
  const d=processing([stage(),stage('embed_image',next,'succeeded')]);assert.equal(summarizeProcessing(d,id,1),'partial');
  assert.equal(summarizeProcessing(d,id,2),'unknown');assert.equal(summarizeProcessing({...d,busy:true},id,1),'running');
  assert.equal(summarizeProcessing(processing([stage('ingestion',step,'succeeded')]),id,1),'unprocessed');
  assert.equal(summarizeProcessing(processing([stage('vision',step,'succeeded')]),id,1),'complete');
  assert.equal(hasJobIssues({state:'succeeded',aiState:'partial'}),true);
});
test('repair uses authoritative stage and exact source, deduplicates alias and rejects stale or busy',()=>{
  const d=processing([stage(),stage('alias')]);assert.equal(repairStages(d,source).length,1);assert.equal(repairStages(d,next).length,0);
  const intent=makeIntent(d,d.stages[0]!,'retry','key')!;assert.equal(checkIntent(d,intent),null);
  assert.ok(checkIntent({...d,generation:3},intent));assert.ok(checkIntent({...d,busy:true},intent));
  assert.ok(checkIntent(processing([stage('vision',next)]),intent));
  assert.equal(makeIntent({...d,busy:true},d.stages[0]!,'retry','key'),null);
});
test('batch waits for observed completion and rechecks eligibility before next request',async()=>{
  const d=processing([stage(),stage('embed_image',next)]);
  const intents=d.stages.map((s,i)=>makeIntent(d,s,'retry','key'+i)!);
  const order:string[]=[];let calls=0;
  const job=(state:Job['state'])=>({id:source,assetId:id,revision:1,state,partial:false,outcome:null}) as Job;
  await runRepairBatch(intents,{read:async()=>{order.push('read');return d;},submit:async(i)=>{order.push(i.capability);calls++;return job('queued');},job:async()=>{order.push('observed');return job('succeeded');},pause:async()=>{},pending:()=>false},new AbortController().signal,()=>{});
  assert.equal(calls,2);assert.deepEqual(order,['read','vision','observed','read','embed_image','observed']);
  calls=0;
  await runRepairBatch(intents,{read:async()=>d,submit:async()=>{calls++;return job('queued');},job:async()=>job('failed'),pause:async()=>{},pending:()=>false},new AbortController().signal,()=>{});
  assert.equal(calls,1);
});
test('batch does not dispatch after uncertain result or cancellation',async()=>{
  const d=processing([stage(),stage('embed_image',next)]),intents=d.stages.map((s,i)=>makeIntent(d,s,'retry','key'+i)!);
  let calls=0;
  const ports={read:async()=>d,submit:async(_i:RecoveryIntent)=>{calls++;throw Error('unknown');},job:async()=>{throw Error('not called');},pause:async()=>{},pending:()=>false};
  await runRepairBatch(intents,ports,new AbortController().signal,()=>{});assert.equal(calls,1);
  const ctrl=new AbortController();ctrl.abort();await runRepairBatch(intents,ports,ctrl.signal,()=>{});assert.equal(calls,1);
});
