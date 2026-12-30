import test from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '../../src/core/errors.ts';
import { probePaths } from '../../src/features/system/contract.ts';
import { createLiveSystemAPI } from '../../src/features/system/live.ts';
import { appendHealthHistory, healthHistoryLimit, StatusController, type HealthHistoryEntry } from '../../src/features/system/status.ts';

test('history is bounded and preserves the newest actual observation',()=>{
  let history:readonly HealthHistoryEntry[]=[];
  for(let i=0;i<healthHistoryLimit+5;i++)history=appendHealthHistory(history,{observedAt:String(i),state:'unknown',services:[],probes:[]});
  assert.equal(history.length,healthHistoryLimit);
  assert.equal(history[0]?.observedAt,'5');
  assert.equal(history.at(-1)?.observedAt,String(healthHistoryLimit+4));
});
test('all failed HTTP probes retain permission distinction and no invented latency',async()=>{
  const controller=new StatusController(createLiveSystemAPI({async get(){throw new AppError('forbidden','denied');}},1000),1500,'live');
  try{
    await controller.check();
    const snapshot=controller.getSnapshot();
    assert.equal(snapshot.state,'unknown');
    const legacy = probePaths.filter(path => !path.startsWith('/core/'));
    assert.deepEqual(snapshot.probes?.map(p => p.path).sort(), legacy.sort());
    assert.ok(snapshot.probes?.every(p=>p.elapsedMs===null&&p.state==='unknown'&&p.reason==='forbidden'));
    assert.equal(snapshot.history?.length,1);
  }finally{controller.dispose();}
});
test('offline adapter checks do not create fake live samples',async()=>{
  const controller=new StatusController({async readHealth(){throw new AppError('offline','No backend adapter is installed.');}},1000,'offline');
  try{
    await controller.check();
    assert.equal(controller.getSnapshot().reason,'adapter_not_installed');
    assert.equal(controller.getSnapshot().history,undefined);
  }finally{controller.dispose();}
});

test('pausing an in-flight probe keeps the last observation and creates no artificial sample', async () => {
  let signal: AbortSignal | undefined;
  const controller = new StatusController({
    async readHealth(context) {
      signal = context?.signal;
      await new Promise<void>(resolve => signal?.addEventListener('abort', () => resolve(), { once: true }));
      throw new AppError('canceled', 'Canceled.');
    },
  }, 1000, 'live');
  try {
    const check = controller.check();
    assert.equal(controller.getSnapshot().checking, true);
    controller.cancelCheck();
    await check;
    assert.equal(signal?.aborted, true);
    assert.deepEqual(
      [controller.getSnapshot().state, controller.getSnapshot().checking, controller.getSnapshot().checkedAt, controller.getSnapshot().history],
      ['unknown', false, null, undefined],
    );
  } finally { controller.dispose(); }
});
