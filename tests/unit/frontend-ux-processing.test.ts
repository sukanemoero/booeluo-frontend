import test from 'node:test';
import assert from 'node:assert/strict';
import { mapJob } from '../../src/features/jobs/live.ts';
import { groupJobs, jobPreviewEligible, jobWallTime, matchingJob } from '../../src/features/jobs/workspace-model.ts';
import { sameReviewItem, validReviewNote, readReviewEvidence } from '../../src/features/review/review-evidence.ts';
import type { ReviewItem } from '../../src/features/review/contract.ts';

const asset='10000000-0000-4000-8000-000000000001';
const jobId='20000000-0000-4000-8000-000000000001';
const otherJob='20000000-0000-4000-8000-000000000002';
function wire(id=jobId,revision=1){
  return {id,asset:{id:asset,revision},plan_version:'p1-storage-v2',state:'succeeded',last_event_seq:2,created_at:'2026-12-13T01:00:00Z',updated_at:'2026-12-13T01:00:05Z',finished_at:'2026-12-13T01:00:05Z'};
}
test('job list preserves page order, groups only exact asset revision, projects timestamps',()=>{
  const a=mapJob(wire()),b=mapJob(wire(otherJob)),c=mapJob(wire('20000000-0000-4000-8000-000000000003',2));
  const groups=groupJobs([a,b,c]);
  assert.deepEqual(groups.map(g=>g.jobs.map(j=>j.id)),[[a.id,b.id],[c.id]]);
  assert.equal(a.createdAt,'2026-12-13T01:00:00Z');
  assert.equal(jobWallTime(a),'5.0 s');
  assert.equal(jobPreviewEligible(a),false);
  assert.equal(matchingJob(a,{...a,cursor:'1'}),false);
  assert.equal(matchingJob(a,{...a,revision:2}),false);
  assert.equal(jobPreviewEligible({...a,securityState:'passed',storageState:'stored',imageStored:true}),true);
  assert.equal(jobPreviewEligible({...a,securityState:'unknown',storageState:'stored',imageStored:true}),false);
});
const item:ReviewItem={id:'30000000-0000-4000-8000-000000000001',kind:'entity_merge',nodeA:'40000000-0000-4000-8000-000000000001',nodeB:'40000000-0000-4000-8000-000000000002',state:'open',createdAt:'2026-12-13T01:00:00Z',payload:{reason:'candidate'}};
test('review guards reject changed target and oversized notes',()=>{
  assert.equal(sameReviewItem(item,{...item}),true);
  assert.equal(sameReviewItem(item,{...item,state:'approved'}),false);
  assert.equal(sameReviewItem(item,{...item,payload:{reason:'different'}}),false);
  assert.equal(validReviewNote('ok'),true);
  assert.equal(validReviewNote('a\nb'),false);
  assert.equal(validReviewNote('圖'.repeat(171)),false);
});
test('review does not guess missing asset revisions or image paths',async()=>{
  let calls=0;
  const result=await readReviewEvidence({...item,assetId:asset},null,async()=>{calls++;throw new Error('must not read');},{});
  assert.equal(calls,0);
  assert.equal(result.image,null);
  assert.equal(result.candidates.length,2);
  assert.ok(result.imageError);
});
