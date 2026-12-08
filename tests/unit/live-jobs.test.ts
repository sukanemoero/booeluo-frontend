import test from 'node:test';
import assert from 'node:assert/strict';
import { mapJob, createLiveJobEvents } from '../../src/features/jobs/index.ts';
const id = '11111111-1111-4111-8111-111111111111';
const asset = '22222222-2222-4222-8222-222222222222';
test('job summary never claims a storage or step result it has not observed', () => {
  const job = mapJob({ id, state: 'pending', asset: { id: asset, revision: 1 }, plan_version: 'p1-storage-v2', last_event_seq: 9 });
  assert.equal(job.imageStored, null); assert.equal(job.steps, null); assert.equal(job.cursor, '9');
});
test('job event adapter ignores duplicates, reports a gap and terminates on end', async () => {
  const got: string[] = [];
  await new Promise<void>((resolve) => {
    createLiveJobEvents({ async read(_path, after, _signal, frame, open) {
      assert.equal(after, '2'); open();
      for (const seq of [2, 3, 5]) frame({ id: String(seq), event: 'step.running', data: JSON.stringify({ job_id: id, seq }) });
      frame({ id: null, event: 'end', data: JSON.stringify({ state: 'succeeded', last_seq: 5 }) });
    } }).subscribe({ jobId: id, afterCursor: '2' }, (e) => got.push(e.kind), (status) => { if (status === 'closed') resolve(); });
  });
  assert.deepEqual(got, ['changed', 'resync_required', 'end']);
});
