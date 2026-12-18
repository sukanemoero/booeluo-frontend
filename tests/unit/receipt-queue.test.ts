import test from 'node:test';
import assert from 'node:assert/strict';
import { mapReceipt } from '../../src/features/upload/live.ts';
import { matchingLocalReceipt, readReceiptJobs, receiptDisplay, receiptJobDisplay, receiptJobFinished, type ReadReceiptJob } from '../../src/features/upload/receipt-view.ts';
import { safePreview, safePreviewSources, uploadTracks } from '../../src/features/upload/progress.ts';
import type { UploadReceipt } from '../../src/features/upload/contract.ts';

const jobId='11111111-1111-4111-8111-111111111111', assetId='22222222-2222-4222-8222-222222222222';
const receipt: UploadReceipt={idempotencyKey:'fixture',jobId,assetId,revision:1,plan:'p2-semantic-v6',state:'queued',storageState:'stored',originalFilename:'image.png',sizeBytes:2048,externalTransfer:null};
const job: Awaited<ReturnType<ReadReceiptJob>>={id:jobId,assetId,revision:1,plan:receipt.plan,state:'succeeded',cursor:'3',post:null,storageState:'stored',securityState:'passed',aiState:'succeeded',previewAvailable:true,steps:[]};
test('receipt row preserves metadata without assuming security or storage',()=>{
  const row=receiptDisplay(receipt);
  assert.equal(row.name,'image.png');assert.equal(row.size,2048);
  assert.deepEqual(uploadTracks(row).map(t=>t.state),['done','done','unknown','unknown','unknown']);
  assert.equal(safePreview(row),null);assert.equal(receiptJobFinished(row),false);
  assert.equal(receiptDisplay({...receipt,sizeBytes:null}).size,null);
  assert.equal(receiptDisplay({...receipt,plan:'p1-storage-v2'}).ai,'disabled');
  assert.equal(mapReceipt({idempotency_key:'fixture',job_id:jobId,asset_id:assetId,asset_revision:1,plan_version:receipt.plan,state:'queued',input:{size_bytes:2048}}).sizeBytes,2048);
});
test('only matching observed job evidence enables receipt previews and completion',()=>{
  const row=receiptJobDisplay(receipt,job);assert.ok(row);
  assert.deepEqual(uploadTracks(row).map(t=>t.state),['done','done','done','done','done']);
  assert.equal(safePreview(row),'/v1/assets/'+assetId+'/media/preview');
  assert.equal(receiptJobFinished(row),true);
  assert.equal(safePreview({...row,followState:'unavailable'}),null);
  for(const invalid of [{...job,revision:2},{...job,id:assetId},{...job,assetId:jobId},{...job,plan:'p1-storage-v2'}])assert.equal(receiptJobDisplay(receipt,invalid),null);
  const local={...row,size:2048};
  assert.equal(matchingLocalReceipt(receipt,[local]),local);
  assert.equal(matchingLocalReceipt({...receipt,idempotencyKey:'different'},[local]),undefined);
});
test('historical job reads are bounded and aborted results are ignored',async()=>{
  let active=0,peak=0,reads=0,results=0;
  const ctrl=new AbortController();
  const read:ReadReceiptJob=async()=>{reads++;active++;peak=Math.max(peak,active);await new Promise<void>(r=>setTimeout(r,2));active--;return job;};
  const receipts=Array.from({length:8},(_,i)=>({...receipt,idempotencyKey:String(i)}));
  await readReceiptJobs(receipts,read,ctrl.signal,(_r,item)=>{assert.ok(item);results++;});
  assert.equal(reads,8);assert.equal(results,8);assert.equal(peak,3);
  results=0;reads=0;const canceled=new AbortController();
  await readReceiptJobs(receipts,async()=>{reads++;canceled.abort();return job;},canceled.signal,()=>{results++;});
  assert.equal(reads,1);assert.equal(results,0);
});

test('exact reuse previews use resolved identity and retain security gates',()=>{
  const row=receiptJobDisplay(receipt,job);assert.ok(row);
  const reused={...row,ingestion:'duplicate' as const,exactReused:true,resolvedAssetId:jobId,resolvedRevision:1,previewAvailable:false};
  assert.deepEqual(safePreviewSources(reused),['/v1/assets/'+jobId+'/media/preview','/v1/assets/'+jobId+'/media/sample']);
  assert.equal(safePreview({...reused,security:'rejected'}),null);
  assert.equal(safePreview({...reused,storageUncertain:true}),null);
  assert.equal(safePreview({...reused,resolvedRevision:null}),null);
  assert.equal(safePreview({...reused,followState:'unavailable'}),null);
});

test('stored uploads fall back to authorized samples, never originals',()=>{
  const row=receiptJobDisplay(receipt,job);assert.ok(row);
  const stored={...row,post:{instanceId:'fixture',postId:'4'}};
  assert.deepEqual(safePreviewSources(stored),['/v1/assets/'+assetId+'/media/preview','/v1/booru/posts/4/media/preview','/v1/assets/'+assetId+'/media/sample','/v1/booru/posts/4/media/sample']);
  assert.deepEqual(safePreviewSources({...stored,security:'pending'}),[]);
  assert.deepEqual(safePreviewSources({...stored,ingestion:'failed'}),[]);
});
