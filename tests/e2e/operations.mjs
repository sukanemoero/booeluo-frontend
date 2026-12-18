// Isolated fixture regression. Start a built OFFLINE preview before running.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const origin=new URL(process.env.BOOELUO_E2E_BASE_URL??'http://127.0.0.1:3000');
if(!['127.0.0.1','localhost'].includes(origin.hostname)||origin.protocol!=='http:')throw new Error('Isolated local preview required.');
const browser=await chromium.launch({headless:true,...(process.env.BOOELUO_BROWSER_EXECUTABLE?{executablePath:process.env.BOOELUO_BROWSER_EXECUTABLE}:{})});
try{
  const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  const config=await(await context.request.get(new URL('/runtime-config.json',origin).href)).json();
  assert.equal(config.dataSource.mode,'offline');assert.equal(config.modules.jobs.enabled,true);
  const page=await context.newPage(),errors=[],writes=[],external=[],reads=[];
  page.on('pageerror',e=>errors.push(e.message));
  const uuid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
  const id=uuid(1),asset=uuid(2),parent=uuid(3),child=uuid(4),finished=uuid(5),worker=uuid(6);
  const job={id,asset:{id:asset,revision:1},plan_version:'fixture-plan',state:'failed',outcome:'failed',last_event_seq:8,storage:{state:'stored',booru_instance:'demo',post_id:1},dimensions:{security:{state:'passed'},ai:'failed'},steps:[{id:parent,name:'fixture-parent',state:'succeeded',attempt:1},{id:child,name:'fixture-child',state:'failed',attempt:1,parent_step_id:parent,error:{code:'fixture_failure',class:'permanent'}},{id:finished,name:'fixture-complete',state:'succeeded',attempt:1}],progress:{completed:3,known:3,expansion_final:true,state_counts:{succeeded:2,failed:1},active_step_ids:[]},failures:{}};
  const now='2026-12-08T01:00:00Z';
  const messaging={generated_at:now,backends:[{name:'fixture-broker',outbox:{pending:3,claimed:0,dead:2,published_last_hour:8},routes:[],broker:{status:'ok',truncated:true,streams:[{name:'fixture-stream',messages:3,bytes:100,consumers:[{name:'fixture-consumer',num_pending:3,num_ack_pending:0,num_redelivered:1}]}]}}]};
  let holdProcessing=null,holdJobs=null,holdAsset=null;
  let allowMedia=false,previewFailures=0,assetRevision=1,processingBlock=null;
  const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3iUAAAAASUVORK5CYII=','base64');
  const assetPath='/v1/assets/'+asset;
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),p=url.pathname;
    if(url.origin!==origin.origin){external.push(url.origin);return route.abort();}
    const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
    if(p==='/runtime-config.json')return json({...config,dataSource:{mode:'live'}});
    if((p.startsWith('/v1/')||p.startsWith('/health/'))&&req.method()!=='GET'){writes.push(p);return json({error:{code:'forbidden'}},403);}
    if(p.startsWith('/v1/'))reads.push(p);
    if(p===`/v1/jobs/${id}`)return json(job);
    if(p===`/v1/jobs/${id}/failures`)return json({items:[{id:1,step_id:child,code:'fixture_failure',class:'permanent',category:'provider',source:'worker',retryable:false,attempt:1,occurred_at:now,next_action:'manual_review'}],next_after:null});
    if(p==='/v1/jobs'&&url.searchParams.has('asset_id'))return json({items:[job],next_cursor:null});
    if(p===`/v1/assets/${asset}/processing`){if(holdProcessing)await holdProcessing;return json({asset_id:asset,asset_revision:1,generation:1,storage_state:'stored',busy:false,blocked_reason:processingBlock,stages:[{capability:'vision',latest_execution:{job_id:id,step_id:child,state:'failed',job_state:'failed',attempt:1,max_attempts:3,updated_at:now},result_state:'missing',retry:{supported:true,allowed:true,affected_steps:['vision']},reprocess:{supported:true,allowed:true}}]});}
    if(p===assetPath&&allowMedia){
      if(holdAsset)await holdAsset;
      return json({id:asset,current_revision:assetRevision,generation:1,lifecycle:'active',revisions:[{revision:assetRevision,lifecycle:'active',storage:{state:'stored'}}],links:{media_preview:assetPath+'/media/preview',media_sample:assetPath+'/media/sample',media_original:assetPath+'/media/original'}});
    }
    if(p===assetPath+'/snapshot'&&allowMedia)return json({error:{code:'not_found'}},404);
    if(p===assetPath+'/media/preview'&&allowMedia){
      if(previewFailures>0){previewFailures--;return json({error:{code:'unavailable'}},503);}
      return route.fulfill({contentType:'image/png',body:pixel});
    }
    if(p===assetPath+'/media/sample'&&allowMedia)return route.fulfill({contentType:'image/png',body:pixel});
    if(p==='/v1/jobs'){if(holdJobs)await holdJobs;return json(url.searchParams.has('cursor')
      ? { items: [], next_cursor: null }
      : { items: [job, { ...job, id: uuid(7) }, { ...job, id: uuid(8), asset: { id: asset, revision: 2 } }], next_cursor: 'fixture-next' });}
    if(p==='/health/live')return json({status:'ok'});
    if(p==='/health/ready')return json({status:'ready'});
    if(p==='/v1/booru/posts')return json({instance_id:'demo',page:1,has_more:false,posts:[]});
    if(p==='/v1/system/health')return json({status:'ok',roles:[]});
    if(p==='/v1/system/ai')return json({enabled:false,plans:[],capabilities:[]});
    if(p==='/v1/frontend/diagnostics')return json({backend_endpoint:'http://127.0.0.1:46273'});
    if(p==='/v1/system/messaging')return json(messaging);
    if(p==='/v1/workers')return json({workers:[{instance_id:worker,role:'worker-embedding',status:'ready',stale:true,active_steps:0,checks:[]}],unattributed_leases:[]});
    if(p.startsWith('/v1/')||p.startsWith('/health/'))return json({error:{code:'unavailable'}},503);
    return route.continue();
  });
  const output = '.artifacts/frontend-ux';
  await mkdir(output, { recursive: true });
  await page.goto(new URL(`/jobs/${id}`,origin).href);
  await page.getByRole('heading',{name:'處理步驟',exact:true}).waitFor();
  const completed=page.getByRole('button',{name:/已終止.*1 個步驟/});await completed.waitFor();
  assert.equal(await completed.getAttribute('aria-expanded'),'false');
  await page.getByRole('button',{name:/fixture-child/}).waitFor();
  assert.equal(reads.some(p=>p.endsWith('/failures')),false);
  await completed.click();await page.getByRole('button',{name:/fixture-complete/}).waitFor();
  await page.locator('summary').filter({hasText:/^異常與重試紀錄$/}).click();
  await page.getByText(/下一步：manual_review/).waitFor();assert.ok(reads.some(p=>p.endsWith('/failures')));
  await page.locator('summary').filter({hasText:/^事件通知$/}).click();await page.getByText('本頁尚未接收到事件通知。',{exact:true}).waitFor();
  assert.equal(await completed.getAttribute('aria-expanded'),'true');
  await page.getByRole('button',{name:'重試整個工作',exact:true}).click();
  await page.getByRole('button',{name:'確認送出一次',exact:true}).waitFor();assert.deepEqual(writes,[]);
  await page.getByRole('button',{name:'關閉',exact:true}).click();
  for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`Job overflow at ${width}px`);}
  await page.screenshot({ path: output + '/job-detail.png', fullPage: true });
  await page.goto(new URL('/jobs',origin).href);
  await page.getByRole('heading', { name: 'Processing' }).waitFor();
  await page.locator('.job-image-group').first().waitFor();
  assert.equal(await page.locator('.job-image-group').count(), 2);
  await page.locator('.job-image-group').filter({ hasText: 'Revision 1 · 2 個本頁任務' }).waitFor();
  await page.locator('.job-image-group').filter({ hasText: 'Revision 2 · 1 個本頁任務' }).waitFor();
  assert.equal(await page.locator('.job-image-group img').count(), 0);
  const groupFrame=await page.locator('.job-image-group .job-image-preview').first().elementHandle();
  const listBox=await groupFrame.boundingBox();
  let resumeJobs;
  holdJobs=new Promise(resolve=>{resumeJobs=resolve;});
  await page.locator('.jobs-workspace .information-toolbar').first().getByRole('button',{name:'重新檢查',exact:true}).click();
  await page.getByText('正在更新工作列表；以下為最近取得的資料。',{exact:true}).waitFor();
  assert.equal(await page.locator('.job-image-group').count(),2);
  assert.ok(await groupFrame.evaluate(el=>el.isConnected));
  const duringBox=await groupFrame.boundingBox();
  assert.equal(duringBox.width,listBox.width);assert.equal(duringBox.height,listBox.height);
  resumeJobs();holdJobs=null;
  await page.getByText('最近取得的工作列表。',{exact:true}).waitFor();
  await page.screenshot({ path: output + '/jobs.png', fullPage: true });
  await page.locator('.jobs-group-rows').first().getByRole('link',{name:'處理異常',exact:true}).first().click();
  const drawer=page.getByRole('dialog',{name:'工作詳情'});await drawer.waitFor();await drawer.getByRole('heading',{name:'處理步驟',exact:true}).waitFor();
  assert.equal(new URL(page.url()).pathname,'/jobs');
  await drawer.getByRole('button',{name:'關閉工作詳情',exact:true}).click();await drawer.waitFor({state:'detached'});
  await page.getByRole('button', { name: '下一頁', exact: true }).click();
  await page.getByText('第 2 頁', { exact: true }).waitFor();
  await page.getByRole('button', { name: '上一頁', exact: true }).click();
  await page.locator('.job-image-group').nth(1).waitFor();
  await page.goto(new URL('/jobs/asset/'+asset+'?revision=1',origin).href);
  const processingTabs=page.getByRole('navigation',{name:'Processing 分頁'});await processingTabs.waitFor();
  assert.equal(await processingTabs.getByRole('button').count(),2);
  await page.getByTestId('job-progress').getByText(/成功 2 · 失敗 1/).waitFor();
  const thumb=page.getByTestId('processing-thumbnail');
  const thumbNode=await thumb.elementHandle(),thumbBox=await thumb.boundingBox();
  const stage=page.locator('.processing-stage-row[data-state="failed"]').first();
  await stage.waitFor();
  const stageNode=await stage.elementHandle();
  let resumeProcessing;
  holdProcessing=new Promise(resolve=>{resumeProcessing=resolve;});
  await page.getByRole('button',{name:'重新讀取',exact:true}).first().click();
  await page.getByText('重新確認中；以下為最近取得的狀態，暫停提交。',{exact:true}).waitFor();
  assert.ok(await stageNode.evaluate(el=>el.isConnected));
  assert.ok(await thumbNode.evaluate(el=>el.isConnected));
  const duringThumb=await thumb.boundingBox();
  assert.equal(duringThumb.width,thumbBox.width);assert.equal(duringThumb.height,thumbBox.height);
  assert.equal(await page.getByRole('button',{name:/批次重試/}).isDisabled(),true);
  resumeProcessing();holdProcessing=null;
  await page.getByText('已取得目前處理狀態。',{exact:true}).waitFor();
  await page.getByRole('button',{name:'工作紀錄',exact:true}).click();
  await page.getByRole('link',{name:'查看工作',exact:true}).first().click();
  await drawer.waitFor();await drawer.getByRole('heading',{name:'處理步驟',exact:true}).waitFor();
  assert.equal(new URL(page.url()).pathname,'/jobs/asset/'+asset);
  await drawer.getByRole('button',{name:'關閉工作詳情',exact:true}).click();
  await drawer.waitFor({state:'detached'});
  // A thumbnail must survive an ordinary same-revision status refresh, use
  // an advertised sample after a failed preview, and clear on revision loss.
  allowMedia=true;previewFailures=1;
  await page.goto(new URL('/jobs/asset/'+asset+'?revision=1',origin).href);
  await page.waitForFunction(path=>{
    const img=document.querySelector('[data-testid="processing-thumbnail"] img');
    return img instanceof HTMLImageElement&&img.getAttribute('src')===path&&img.complete&&img.naturalWidth>0;
  },assetPath+'/media/sample');
  const mediaThumb=page.getByTestId('processing-thumbnail').locator('img');
  const mediaNode=await mediaThumb.elementHandle();
  assert.equal(reads.includes(assetPath+'/media/original'),false,'Processing never preloads originals');
  processingBlock='reprocess temporarily disabled';
  let resumeAsset;
  holdAsset=new Promise(resolve=>{resumeAsset=resolve;});
  const revalidation=page.waitForRequest(req=>new URL(req.url()).pathname===assetPath);
  await page.getByRole('button',{name:'重新讀取',exact:true}).first().click();
  await revalidation;
  assert.ok(await mediaNode.evaluate(el=>el.isConnected&&el.naturalWidth>0));
  const snapshotResponse=page.waitForResponse(response=>new URL(response.url()).pathname===assetPath+'/snapshot');
  resumeAsset();holdAsset=null;
  await snapshotResponse;
  await mediaThumb.waitFor();
  assert.ok(await mediaNode.evaluate(el=>el.isConnected&&el.naturalWidth>0));
  assetRevision=2;
  await page.getByRole('button',{name:'重新讀取',exact:true}).first().click();
  await mediaThumb.waitFor({state:'detached'});
  assert.equal(await page.getByTestId('processing-thumbnail').locator('img').count(),0);
  await page.goto(new URL('/system',origin).href);
  await page.getByRole('heading',{name:'Ping Monitor'}).waitFor();
  const refresh = page.getByRole('button', { name: '立即檢查' });
  await page.locator('.monitor-ms').filter({ hasText: /\d+ ms/ }).first().waitFor();
  const healthReads = reads.filter(path => path === '/v1/system/health').length;
  await refresh.click();
  await page.waitForFunction(() => document.querySelectorAll('.monitor-history-strip .monitor-sample').length >= 10);
  assert.equal(reads.filter(path => path === '/v1/system/health').length, healthReads + 1);
  assert.match(await page.locator('.monitor-sample').first().getAttribute('title'), /\d/);
  await page.screenshot({ path: output + '/ping-monitor.png', fullPage: true });
  await page.getByRole('button',{name:'Diagnostics',exact:true}).click();
  await page.getByText('Messaging 有需要注意或尚未確認的項目，請查看 Queue / Messaging。',{exact:true}).waitFor();
  await page.getByRole('checkbox',{name:'只看異常／尚未確認'}).check();
  assert.equal(await page.getByRole('button',{name:/AI Providers/}).count(),0,'disabled is not an issue');
  await page.getByRole('button',{name:'Queue / Messaging',exact:true}).click();
  await page.getByRole('heading',{name:'Messaging / Outbox',exact:true}).waitFor();
  await page.getByText('fixture-consumer',{exact:true}).waitFor();
  await page.getByText('Broker 明細已截斷；下列不是完整清單。',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Workers',exact:true}).click();
  await page.getByText(worker,{exact:true}).first().waitFor();
  for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`System overflow at ${width}px`);}
  assert.deepEqual(writes,[]);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('Operations fixture passed. No real backend or provider request was forwarded.');
}finally{await browser.close();}
