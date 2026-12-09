import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { JobEvent, JobState, JobStep } from '../../src/features/jobs/contract.ts';
import { mapJob } from '../../src/features/jobs/live.ts';
import { observeJob } from '../../src/features/jobs/monitor.ts';
import { appendJobEvent, buildStepForest, canCancel, canRetry, eventLimit, stepActive, type ObservedJobEvent, type StepNode } from '../../src/features/jobs/presentation.ts';
import { brokerNeedsAttention, mapMessagingOverview } from '../../src/features/system/messaging-model.ts';
import { needsAttention, serviceCounts, workerNeedsAttention } from '../../src/features/system/presentation.ts';
import { createLiveSystemAPI } from '../../src/features/system/live.ts';
import { StatusController } from '../../src/features/system/status.ts';
import { AppError } from '../../src/core/errors.ts';
const id='00000000-0000-4000-8000-000000000001';
const step=(id:string|null,state:JobState='queued',parentStepId:string|null=null):JobStep=>({id,name:id??'legacy',state,parentStepId,attempts:1,dispatchGeneration:null,capacityDeferrals:null,retryBudgetUsed:null,blockedSince:null,profileId:null,optional:null,branchKey:null,blockedReason:null,errorCode:null,errorClass:null,execution:null});
const flatten=(roots:readonly StepNode[]):StepNode[]=>roots.flatMap(n=>[n,...flatten(n.children)]);
const job=(state:JobState='running',storage='stored',seq=1)=>mapJob({id,asset:{id,revision:1},plan_version:'fixture',state,last_event_seq:seq,storage:{state:storage},steps:[]});

test('fan-out retains original sibling order and promotes attention without inventing dependencies',()=>{
  const steps=[step('root','succeeded'),step('a','running','root'),step('b','failed','root'),step('independent','queued')];
  const roots=buildStepForest(steps,['a']);assert.deepEqual(roots.map(r=>r.step.id),['root','independent']);
  assert.deepEqual(roots[0]?.children.map(r=>r.step.id),['a','b']);assert.equal(roots[0]?.group,'attention');assert.equal(roots[0]?.count,3);
  assert.equal(stepActive(steps[1]!,[]),false);assert.equal(stepActive(steps[1]!,null),true);
});
test('missing, duplicate, cyclic and over-deep parent links never lose steps',()=>{
  const malformed=[step('a','queued','b'),step('b','queued','a'),step('dup'),step('dup'),step('orphan','queued','dup'),step(null,'queued','missing'),...Array.from({length:40},(_,i)=>step(`d${i}`,'queued',i?`d${i-1}`:null))];
  const rows=flatten(buildStepForest(malformed));assert.equal(rows.length,malformed.length);assert.equal(new Set(rows.map(r=>r.key)).size,rows.length);assert.ok(rows.some(r=>r.linkIssue?.includes('循環')));assert.ok(rows.some(r=>r.linkIssue?.includes('層級')));assert.ok(rows.filter(r=>r.linkIssue).every(r=>r.group==='attention'));
});
test('retry and cancellation keep storage reconciliation and duplicate cancel guards',()=>{
  assert.equal(canRetry(job('failed')),true);assert.equal(canRetry(job('failed','uncertain')),false);assert.equal(canRetry(job('failed','unresolved')),false);assert.equal(canRetry(job('running')),false);
  assert.equal(canCancel(job('running')),true);assert.equal(canCancel(job('cancel_requested')),false);assert.equal(canCancel(job('succeeded')),false);
});
test('notification buffer is bounded, job-scoped and preserves reset sequence semantics',()=>{
  let history:readonly ObservedJobEvent[]=[];
  for(let n=1;n<=50;n++)history=appendJobEvent(history,id,{jobId:id,seq:n,kind:'changed'},'local-time');
  assert.equal(history.length,eventLimit);assert.equal(history[0]?.seq,11);
  assert.strictEqual(appendJobEvent(history,id,{jobId:'other',seq:51,kind:'changed'},'local-time'),history);
  history=appendJobEvent(history,id,{jobId:id,seq:2,kind:'resync_required'},'local-time');assert.equal(history.at(-1)?.kind,'resync_required');assert.equal(history.at(-1)?.seq,2);
});
test('monitor still coalesces reads and publishes received event metadata with snapshots',async()=>{
  let reads=0;let fire:((e:JobEvent)=>void)|undefined;let seen=0;let lastCursor='';
  let resolve!:()=>void;const refreshed=new Promise<void>(r=>{resolve=r;});
  const monitor=observeJob({async getJob(){return job('running','stored',++reads===1?1:4);}}, {subscribe(_scope,onEvent,onStatus){fire=onEvent;onStatus('connected');return()=>{};}},id,snapshot=>{seen=snapshot.recentEvents.length;lastCursor=snapshot.job?.cursor??'';if(lastCursor==='4'&&!snapshot.checking)resolve();});
  try{await new Promise(r=>setTimeout(r,15));assert.ok(fire);for(let seq=2;seq<=4;seq++)fire({jobId:id,seq,kind:'changed'});await Promise.race([refreshed,new Promise<never>((_,reject)=>{const timer=setTimeout(()=>reject(new Error('monitor did not refresh')),1500);timer.unref();})]);assert.equal(reads,2);assert.equal(seen,3);assert.equal(lastCursor,'4');}finally{monitor.dispose();}
});
const messaging={generated_at:'2026-12-08T01:00:00Z',backends:[{name:'primary',outbox:{pending:0,dead:2},routes:[{revision:3,description:'DO_NOT_KEEP'}],broker:{status:'ok',truncated:true,endpoint:'https://DO_NOT_KEEP.example',streams:[{name:'jobs',messages:10,bytes:2048,consumers:[{name:'worker',num_pending:4,num_ack_pending:2,num_redelivered:1}]}]}}]};
test('messaging projection preserves hierarchy and explicit unknowns, strips unrelated data',()=>{
  const m=mapMessagingOverview(messaging);const b=m.backends[0]!;assert.equal(b.outbox.pending,0);assert.equal(b.outbox.claimed,null);assert.equal(b.outbox.dead,2);assert.equal(b.streams?.[0]?.consumers?.[0]?.redelivered,1);assert.equal(b.streams?.[0]?.consumers?.[0]?.waiting,null);assert.equal(b.truncated,true);assert.equal(brokerNeedsAttention(b),true);assert.ok(!JSON.stringify(m).includes('DO_NOT_KEEP'));
  const absent=mapMessagingOverview({backends:[{name:'secondary',outbox:{dead:0},broker:{status:'not_configured'}}]}).backends[0]!;assert.equal(absent.streams,null);assert.equal(absent.routes,null);assert.equal(brokerNeedsAttention(absent),false);
});
test('disabled services are distinct from unknown, stale and stopped',()=>{
  assert.deepEqual(serviceCounts([{id:'ai',state:'disabled',reason:'disabled'},{id:'booru',state:'online',reason:'ok'},{id:'scanner',state:'unknown',reason:'not_observed'}]),{online:1,degraded:0,offline:0,unknown:1,disabled:1});assert.equal(needsAttention('disabled'),false);assert.equal(needsAttention('unknown'),true);assert.equal(workerNeedsAttention({status:'ready',stale:null}),true);assert.equal(workerNeedsAttention({status:'ready',stale:false}),false);assert.equal(workerNeedsAttention({status:'stopped',stale:false}),true);
});
test('structured messaging is carried by existing health probe and cleared on failed status read',async()=>{
  const paths:string[]=[];let fail=false;
  const api=createLiveSystemAPI({async get(path){paths.push(path);if(fail)throw new AppError('offline','fixture');if(path==='/health/live')return {status:'ok'};if(path==='/health/ready')return {status:'ready'};if(path==='/v1/booru/posts')return {instance_id:'demo',posts:[]};if(path==='/v1/system/health')return {status:'ok',roles:[]};if(path==='/v1/system/ai')return {enabled:false,plans:[],capabilities:[]};if(path==='/v1/frontend/diagnostics')return {backend_endpoint:'http://127.0.0.1:46273'};if(path==='/v1/system/messaging')return messaging;throw new Error(path);}},1000);
  const controller=new StatusController(api,1000,'live');try{await controller.check();assert.equal(controller.getSnapshot().messaging?.data?.backends[0]?.outbox.dead,2);assert.equal(paths.filter(p=>p==='/v1/system/messaging').length,1);fail=true;await controller.check();assert.equal(controller.getSnapshot().messaging?.data??null,null);}finally{controller.dispose();}
});
