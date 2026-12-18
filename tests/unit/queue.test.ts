import test from 'node:test';
import assert from 'node:assert/strict';
import { UploadQueue } from '../../src/features/upload/index.ts';
const config = { enabled: true, maxConcurrent: 3, maxFilesPerBatch: 100, maxQueueItems: 200, maxFileBytes: 16777216, allowedExtensions: ['.png', '.jpg', '.jpeg'] };
const file = (name = 'synthetic.png', size = 12) => ({ name, size, type: 'image/png', lastModified: 0 });
const metadata = { tags: '', source: '', analyze: false };
test('100 mixed files remain independent and no content receives safety approval', () => { const q = new UploadQueue(config); const files = Array.from({ length: 100 }, (_, i) => file(`fixture-${i}.${i % 10 === 0 ? 'exe' : 'png'}`)); assert.deepEqual(q.add(files, metadata), { added: 100, omitted: 0 }); q.start(); const s = q.getSnapshot(); assert.equal(s.items.filter((i) => i.transfer === 'client_rejected').length, 10); assert.equal(s.items.filter((i) => i.transfer === 'blocked').length, 90); assert.ok(s.items.every((i) => i.acceptance === 'not_accepted' && i.security === 'not_checked' && i.ingestion === 'not_started')); assert.equal(new Set(s.items.map((i) => i.idempotencyKey)).size, 100); });
test('no File/Blob or arbitrary descriptor properties are retained', () => { const q = new UploadQueue(config); const descriptor = { ...file(), privateBytes: 'private sentinel', arrayBuffer() { throw new Error('must never be called'); } }; q.add([descriptor], metadata); assert.ok(!JSON.stringify(q.getSnapshot()).includes('private sentinel')); assert.ok(!('arrayBuffer' in (q.getSnapshot().items[0] ?? {}))); });
test('limits are bounded across batches', () => { const q = new UploadQueue(config); assert.deepEqual(q.add(Array.from({ length: 150 }, () => file()), metadata), { added: 100, omitted: 50 }); q.add(Array.from({ length: 100 }, () => file()), metadata); assert.deepEqual(q.add([file()], metadata), { added: 0, omitted: 1 }); });
test('size, empty file, extension and invalid metadata reject locally, not as malware', () => { const q = new UploadQueue(config); q.add([file('a.png', 0), file('a.png', Infinity), file('a.png', 16777217), file('a.svg')], metadata); assert.deepEqual(q.getSnapshot().items.map((i) => i.reason), ['empty', 'metadata', 'size', 'extension']); assert.ok(q.getSnapshot().items.every((i) => i.security === 'not_checked')); });
test('pause stops local submission; resume never claims transfer', () => { const q = new UploadQueue(config); q.add([file()], metadata); q.setPaused(true); q.start(); assert.equal(q.getSnapshot().items[0]?.transfer, 'paused'); q.setPaused(false); assert.equal(q.getSnapshot().items[0]?.transfer, 'local_queued'); });
test('retry keeps stable identity and stays offline', () => { const q = new UploadQueue(config); q.add([file()], metadata); q.start(); const original = q.getSnapshot().items[0]; assert.ok(original); q.retry(original.id); assert.equal(q.getSnapshot().items[0]?.idempotencyKey, original.idempotencyKey); assert.equal(q.getSnapshot().items[0]?.ingestion, 'not_started'); });
test('cancel and clear only remove local records', () => { const q = new UploadQueue(config); q.add([file(), file('rejected.exe')], metadata); const id = q.getSnapshot().items[0]?.id; assert.ok(id); q.cancel(id); q.clearInactive(); assert.equal(q.getSnapshot().items.length, 0); });
test('same filename/size do not imply duplicate content', () => { const q = new UploadQueue(config); q.add([file(), file()], metadata); assert.notEqual(q.getSnapshot().items[0]?.idempotencyKey, q.getSnapshot().items[1]?.idempotencyKey); });
test('snapshot identity is stable and subscriptions clean up', () => { const q = new UploadQueue(config); assert.equal(q.getSnapshot(), q.getSnapshot()); let calls = 0; const unsub = q.subscribe(() => calls++); q.add([file()], metadata); unsub(); q.start(); assert.equal(calls, 1); q.dispose(); assert.equal(q.getSnapshot().items.length, 0); });
test('a new scope resets local records, never resumes files after reload', () => { const q = new UploadQueue(config); q.add([file()], metadata); assert.equal(new UploadQueue(config).getSnapshot().items.length, 0); });
test('disabled queue cannot accept records', () => { const q = new UploadQueue({ ...config, enabled: false }); assert.deepEqual(q.add([file()], metadata), { added: 0, omitted: 1 }); });

test('offline blocked uploads can be removed and cleared without dropping waiting files',()=>{
  const q=new UploadQueue(config);
  try{
    q.add([file(),file()],metadata);q.start();
    const first=q.getSnapshot().items[0];assert.ok(first);
    q.remove(first.id);q.add([file()],metadata);
    q.clearInactive();
    assert.deepEqual(q.getSnapshot().items.map(i=>i.transfer),['local_queued']);
  }finally{q.dispose();}
});
