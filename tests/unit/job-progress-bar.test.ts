import test from 'node:test';
import assert from 'node:assert/strict';
import { jobProgressModel } from '../../src/core/job-progress.ts';
const base={known:16,completed:16,expansionFinal:true,stateCounts:{succeeded:12,failed:4},activeStepIds:null};
test('progress uses actual job steps, not capability aliases',()=>{
  const m=jobProgressModel(base);assert.equal(m?.known,16);assert.deepEqual(m?.segments.map(s=>[s.key,s.count]),[['succeeded',12],['failed',4]]);
});
test('dynamic expansion, cancellation and waiting are distinct',()=>{
  const m=jobProgressModel({...base,known:10,completed:3,expansionFinal:false,stateCounts:{succeeded:1,failed:1,canceled:1,running:3,retry_wait:2,queued:2}});
  assert.equal(m?.expansionFinal,false);assert.equal(m?.segments.find(s=>s.key==='retry_wait')?.count,2);
});
test('missing or inconsistent classification is not colored as success',()=>{
  assert.equal(jobProgressModel(null),null);assert.equal(jobProgressModel({...base,completed:17}),null);
  for(const counts of [null,{succeeded:17},{succeeded:16,failed:1},{succeeded:12,failed:3}]){const m=jobProgressModel({...base,stateCounts:counts});assert.equal(m?.categorized,false);assert.equal(m?.segments[0]?.key,'terminal');}
});
