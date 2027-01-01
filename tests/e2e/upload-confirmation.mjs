// Isolated intercepted Live Mode fixture; no real backend or private media.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const origin = new URL(process.env.BOOELUO_E2E_BASE_URL ?? 'http://127.0.0.1:3000');
if (!['127.0.0.1','localhost'].includes(origin.hostname) || origin.protocol !== 'http:') throw new Error('Isolated local preview required.');
const browser = await chromium.launch({headless:true,...(process.env.BOOELUO_BROWSER_EXECUTABLE?{executablePath:process.env.BOOELUO_BROWSER_EXECUTABLE}:{})});
async function assertRowGeometry(rows, width, expectedLength) {
  const boxes = await rows.evaluateAll((items) => items.map(item => {
    const main = item.querySelector('.upload-row-main');
    const mainBox = main.getBoundingClientRect();
    const areas = Array.from(main.children, el => el.getBoundingClientRect());
    const title = main.querySelector('.upload-row-filename');
    const range = document.createRange();
    range.selectNodeContents(title);
    const titleBox = title.getBoundingClientRect();
    const text = Array.from(range.getClientRects()).filter(box => box.top < titleBox.bottom - 1);
    const wrapped = new Set(text.map(box => Math.round(box.top))).size;
    const titleTruncated = title.scrollHeight > title.clientHeight + 1;
    const inside = (area, outer) => area.left >= outer.left - 1 && area.right <= outer.right + 1
      && area.top >= outer.top - 1 && area.bottom <= outer.bottom + 1;
    const overlapping = (a, b) => a.right > b.left + 1 && b.right > a.left + 1 && a.bottom > b.top + 1 && b.bottom > a.top + 1;
    const controls = Array.from(main.querySelectorAll('.upload-row-actions .button'));
    const visual = main.querySelector('.upload-row-visual').getBoundingClientRect();
    const arrow = main.querySelector('.upload-details-toggle').getBoundingClientRect();
    const preview = main.querySelector('.queue-preview').getBoundingClientRect();
    const rail = item.querySelector('.upload-row-selection')?.getBoundingClientRect();
    const row = item.getBoundingClientRect();
    const railInput = item.querySelector('.upload-row-select')?.getBoundingClientRect();
    const receipt = item.classList.contains('upload-receipt-item');
    return {
      alignment: [preview.left - row.left, main.querySelector('.upload-info').getBoundingClientRect().left - row.left, main.querySelector('.upload-row-status').getBoundingClientRect().left - row.left, main.querySelector('.upload-row-actions').getBoundingClientRect().left - row.left, row.right - mainBox.right].map(x=>Math.round(x)),
      arrowBesidePreview: inside(arrow, visual) && inside(preview, visual)
        && arrow.right <= preview.left + 1 && arrow.width >= 27
        && Math.abs(arrow.height - preview.height) <= 2,
      selectionRail: receipt ? !rail && !railInput : !!rail && !!railInput
        && rail.width >= (innerWidth <= 680 ? 44 : 40) && rail.height >= row.height - 2
        && rail.left >= mainBox.right && Math.abs(rail.right - row.right) <= 1
        && inside(railInput, rail) && railInput.width >= rail.width - 1 && railInput.height >= rail.height - 1,
      name: title.textContent,
      height: Math.round(item.getBoundingClientRect().height),
      thumb: Math.round(main.querySelector('.queue-preview').getBoundingClientRect().width),
      wrapped,
      clips: (titleTruncated && title.textContent.length <= 100)
        || !text.every(box => box.right <= titleBox.right + 1 && box.left >= titleBox.left - 1)
        || controls.some(el => el.scrollWidth > el.clientWidth + 1),
      overlaps: areas.some((box, index) => areas.slice(index + 1).some(other => overlapping(box, other))),
      outside: !areas.every(box => inside(box, mainBox)) || mainBox.right > innerWidth,
    };
  }));
  assert.equal(boxes.length, expectedLength);
  for (const row of boxes) {
    const diagnostic = `${width}px: ${JSON.stringify(row)}`;
    assert.ok(!row.clips && !row.overlaps && !row.outside && row.arrowBesidePreview && row.selectionRail, diagnostic);
    assert.deepEqual(row.alignment, boxes[0].alignment, 'local and receipt columns must align at '+width+'px');
    assert.ok(row.thumb >= 56 && row.thumb <= 72, diagnostic);
    assert.ok(row.wrapped > 0 && row.wrapped <= 2, diagnostic);
    if (width >= 1024 && row.name.length < 100) assert.ok(row.height >= 72 && row.height <= 110, diagnostic);
    if (width <= 390) assert.ok(row.height <= 285, diagnostic);
  }
  return boxes.map(({ name, height }) => ({ name, height }));
}

try {
  const context = await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce',serviceWorkers:'block'});
  const config = await (await context.request.get(new URL('/runtime-config.json',origin).href)).json();
  assert.equal(config.dataSource.mode,'offline');
  const page=await context.newPage();
  const uploads=[], external=[], unexpectedWrites=[], errors=[], mediaReads=[];
  let finishUploads;
  const waitForTransferObservation = new Promise(resolve => { finishUploads = resolve; });
  page.on('pageerror',e=>errors.push(e.message));
  const ai='p2-semantic-v6', storage='p1-storage-v2';
  const catalog={enabled:true,capabilities:[],default_plan:storage,plans:[{version:storage,ai:false,available:true},{version:ai,ai:true,available:true}]};
  const uuid = number => `00000000-0000-4000-8000-${String(number).padStart(12,'0')}`;
  const longFilename = 'synthetic-' + 'LongFilenameWithoutSpaces'.repeat(5) + '.png';
  const observations = [
    { filename: 'processing.png', job: 'running', ai: 'running', security: 'passed', storage: 'stored' },
    { filename: 'retry.png', job: 'retry_wait', ai: 'retry_wait', security: 'passed', storage: 'stored' },
    { filename: 'completed.png', job: 'succeeded', ai: 'succeeded', security: 'passed', storage: 'stored' },
    { filename: 'rejected.png', job: 'failed', ai: 'disabled', security: 'rejected', storage: 'failed' },
    { filename: longFilename, job: 'failed', ai: 'blocked', security: 'passed', storage: 'needs_reconciliation' },
  ];
  const receipts = observations.map((row, index) => ({
    idempotency_key: `fixture-receipt-${index}`, job_id: uuid(index+1), asset_id: uuid(index+11),
    asset_revision: 1, plan_version: ai, state: row.job, batch: 'fixture-batch',
    original_filename: row.filename, input: { size_bytes: 987654 },
  }));
  const jobs = new Map(receipts.map((receipt, index) => {
    const row = observations[index];
    const verified = row.security === 'passed' && row.storage === 'stored';
    const steps = [{ id: uuid(index+21), name: 'vision', state: row.job, attempt: 1,
      ...(row.job === 'retry_wait' ? { blocked: { reason: 'waiting_for_provider_capacity' } } : {}),
      ...(row.job === 'running' ? { execution: { attempt: 1, phase: 'provider_http_exchange', worker_role: 'worker-vision', provider_request_count: 1 } } : {}),
    }];
    if (verified) steps.unshift({ id: uuid(index+41), name: 'metadata', state: 'succeeded', attempt: 1 });
    return [`/v1/jobs/${receipt.job_id}`, {
      id: receipt.job_id, asset: { id: receipt.asset_id, revision: 1 }, plan_version: ai, state: row.job, last_event_seq: 3, steps,
      dimensions: { security: { state: row.security, preview_available: verified }, ai: row.ai, ingestion: row.storage },
      storage: verified ? { state: 'stored', booru_instance: 'fixture', post_id: index+1 }
        : { state: row.storage === 'needs_reconciliation' ? 'uncertain' : row.storage },
      progress: { completed: steps.filter(s=>['succeeded','failed','canceled','superseded'].includes(s.state)).length, known: steps.length, expansion_final: row.job !== 'running' },
    }];
  }));
  const assets = new Map(receipts.flatMap((receipt, index) => {
    const row = observations[index];
    if (row.security !== 'passed' || row.storage !== 'stored') return [];
    const postId = index + 1;
    return [[`/v1/assets/${receipt.asset_id}`, {
      id: receipt.asset_id, current_revision: 1, generation: 1, lifecycle: 'active',
      revisions: [{ revision: 1, lifecycle: 'active', size_bytes: 987654, storage: { state: 'stored', booru_instance_id: 'fixture', external_post_id: postId } }],
      links: {
        booru_post: `/v1/booru/posts/${postId}`,
        media_preview: `/v1/assets/${receipt.asset_id}/media/preview`,
        media_sample: `/v1/assets/${receipt.asset_id}/media/sample`,
      },
      attributes: { measurements: [{ revision: 1, oriented_width: 1, oriented_height: 1 }] },
      tags: { booru: { tags: [] }, technical: [], writeback: [] },
      jobs: [{ id: receipt.job_id, plan_version: ai, state: row.job, asset_revision: 1 }],
    }]];
  }));
  const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3iUAAAAASUVORK5CYII=', 'base64');
  await page.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url()),p=url.pathname;
    if(url.origin!==origin.origin){external.push(url.origin);return route.abort();}
    const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
    if(p==='/runtime-config.json')return json({...config,dataSource:{mode:'live'},modules:{...config.modules,upload:{...config.modules.upload,enabled:true},analysis:{...config.modules.analysis,enabled:true}}});
    if(p==='/v1/system/ai')return json(catalog);
    if(p==='/v1/uploads'&&request.method()==='POST'){
      uploads.push(Object.fromEntries(url.searchParams));
      await waitForTransferObservation;
      return json({error:{code:'forbidden',message:'Fixture blocks storage'}},403);
    }
    if(p==='/v1/uploads')return json({receipts: url.searchParams.has('idempotency_key') ? [] : receipts,next_cursor:null});
    if(jobs.has(p))return json(jobs.get(p));
    if(assets.has(p))return json(assets.get(p));
    if(/^\/v1\/assets\/[^/]+\/snapshot$/.test(p))return json({error:{code:'not_found'}},404);
    if(p.endsWith('/media/preview')){
      mediaReads.push(p);
      return route.fulfill({contentType:'image/png',body:pixel});
    }
    if(p.startsWith('/v1/')||p.startsWith('/health/')){
      if(request.method()!=='GET')unexpectedWrites.push(p);
      return json({error:{code:'unavailable'}},503);
    }
    return route.continue();
  });
  await page.goto(new URL('/upload',origin).href);
  const plan=page.getByLabel('處理方案',{exact:true});
  await page.waitForFunction(ai=>Array.from(document.querySelectorAll('select option')).some(o=>o.value===ai&&!o.disabled),ai);
  await plan.selectOption(ai);
  const group=page.getByRole('region',{name:'本批確認送出'});
  const consent=group.getByRole('checkbox',{name:/我已確認本批 AI 外傳授權/});
  const submit=group.getByRole('button',{name:'確認送出',exact:true});
  assert.equal(await consent.isDisabled(),true);
  const input=page.locator('input[type=file]');
  const add=name=>input.setInputFiles({name,mimeType:'image/png',buffer:Buffer.from('synthetic fixture; intercepted before storage')});
  await add('one.png');
  assert.equal(await consent.isChecked(),false);
  assert.equal(await consent.isEnabled(),true);
  assert.equal(await submit.isEnabled(),true);
  assert.equal(uploads.length,0);
  const checkboxBox=await consent.boundingBox(),submitBox=await submit.boundingBox();
  assert.ok(checkboxBox&&submitBox&&checkboxBox.x<submitBox.x&&checkboxBox.y<submitBox.y+submitBox.height&&submitBox.y<checkboxBox.y+checkboxBox.height,'consent and submit must be adjacent on desktop');
  await submit.click();
  await group.getByText(/請先確認本批圖片及衍生資料可外傳/).waitFor();
  assert.equal(await consent.evaluate(el=>el===document.activeElement),true);
  assert.equal(uploads.length,0);
  const localRows = page.locator('.upload-item:not(.upload-receipt-item)');
  const recoveredRows = page.locator('.upload-receipt-item');
  assert.equal(await localRows.count(),1);
  await consent.check();
  await add('two.png');
  assert.equal(await page.locator('.global-upload').count(), 0, 'queue shortcut must not cover its own workspace controls');
  assert.equal(await consent.isChecked(),false);
  await consent.check();
  await plan.selectOption(storage);
  assert.equal(await consent.count(),0);
  await plan.selectOption(ai);
  assert.equal(await consent.isChecked(),false);
  await recoveredRows.filter({hasText:'processing.png'}).getByRole('group', {name:'階段狀態'}).getByText('AI：處理中', {exact:true}).waitFor();
  await recoveredRows.filter({hasText:'processing.png'}).getByRole('group', {name:'階段狀態'}).getByText('儲存：已儲存', {exact:true}).waitFor();
  await recoveredRows.filter({hasText:'retry.png'}).getByText('等待 Provider 容量', {exact:true}).waitFor();
  await recoveredRows.filter({hasText:'completed.png'}).getByRole('group', {name:'階段狀態'}).getByText('工作：已完成', {exact:true}).waitFor();
  await recoveredRows.filter({hasText:'rejected.png'}).getByRole('group', {name:'階段狀態'}).getByText('安全：已拒絕', {exact:true}).waitFor();
  await recoveredRows.filter({hasText:longFilename}).getByText('須完成儲存對帳才能移除', {exact:true}).waitFor();
  await recoveredRows.locator('img').nth(2).waitFor();
  assert.equal(await recoveredRows.locator('img').count(),3);
  assert.equal(await recoveredRows.locator('.queue-preview a.upload-preview-link').count(),3);
  assert.equal(await localRows.locator('img').count(),0);
  assert.equal(await localRows.locator('.queue-preview a.upload-preview-link').count(),0);
  assert.equal(await recoveredRows.getByRole('checkbox').count(),0,'receipt rows are not batch-selectable');
  assert.equal(await recoveredRows.locator('.upload-selection-indicator').count(),0);
  const firstLocal = localRows.first();
  const selectionBar = firstLocal.getByRole('checkbox',{name:'選取 one.png',exact:true});
  const indicator = firstLocal.locator('.upload-selection-indicator');
  const cancelSelected = page.getByRole('button',{name:'取消選取的上傳',exact:true});
  assert.equal(await cancelSelected.isDisabled(),true);
  assert.equal(await selectionBar.isChecked(),false);
  assert.equal(await indicator.evaluate(el=>el.getBoundingClientRect().width),4);
  const selectionBounds = await selectionBar.boundingBox();
  assert.ok(selectionBounds && selectionBounds.width >= 40);
  // This clicks the transparent left side of the rail, far from the bar.
  await selectionBar.click({position:{x:5,y:Math.floor(selectionBounds.height/2)}});
  assert.equal(await selectionBar.isChecked(),true);
  assert.equal(await indicator.evaluate(el=>el.getBoundingClientRect().width),6);
  assert.equal(await cancelSelected.isEnabled(),true);
  await page.getByText('目前可見已選 1 項',{exact:true}).waitFor();
  const queueTabs=page.getByRole('group',{name:'佇列篩選'});
  await queueTabs.getByRole('button',{name:'進行中',exact:true}).click();
  await page.getByText(/目前可見已選 0 項.*另有 1 項不在目前篩選/).waitFor();
  assert.equal(await cancelSelected.isDisabled(),true);
  assert.equal(await page.getByRole('button',{name:'連同隱藏共取消 1 項',exact:true}).count(),1);
  await queueTabs.getByRole('button',{name:'全部',exact:true}).click();
  await page.getByText('目前可見已選 1 項',{exact:true}).waitFor();
  assert.equal(await selectionBar.isChecked(),true);
  assert.equal(await firstLocal.getAttribute('data-motion-phase'),'collapsed','selection is not disclosure');
  await cancelSelected.click();
  const cancellationDialog = page.getByRole('region',{name:'確認取消'});
  await cancellationDialog.getByText(/取消選定的 1 個項目/).waitFor();
  await cancellationDialog.getByRole('button',{name:'返回',exact:true}).click();
  await selectionBar.focus();
  await page.keyboard.press('Space');
  assert.equal(await selectionBar.isChecked(),false);
  assert.equal(await cancelSelected.isDisabled(),true);
  assert.ok(mediaReads.every(path => receipts.slice(0,3).some(r => path.includes(r.asset_id))));

  const output = '.artifacts/frontend-ux';
  await mkdir(output, { recursive: true });
  const queue = page.locator('.upload-unified-queue');
  const dimensions = {};
  for (const width of [1440,1024,768,390,320]) {
    await page.setViewportSize({width,height:900});
    assert.ok(await group.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'submit group must not overflow');
    assert.ok(await consent.isVisible());
    assert.ok(await submit.isVisible());
    dimensions[width] = (await assertRowGeometry(page.locator('.upload-item'), width, 7)).map(box => box.height);
    if (width === 1440) await queue.screenshot({ path: output + '/upload-queue-desktop.png' });
    if (width === 320) {
      await page.emulateMedia({colorScheme:'dark'});
      await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
      await assertRowGeometry(page.locator('.upload-item'), width, 7);
      await queue.screenshot({ path: output + '/upload-queue-mobile-dark.png' });
      await page.emulateMedia({colorScheme:'light'});
    }
  }
  console.log('Collapsed queue row heights:', JSON.stringify(dimensions));
  await page.setViewportSize({width:1440,height:1000});

  const processing = recoveredRows.filter({hasText:'processing.png'});
  const trigger = processing.getByRole('button',{name:'詳細資料',exact:true});
  const coarse = processing.locator('.pipeline-main .process-track');
  const fine = processing.locator('.pipeline-steps .process-track');
  const preview = processing.locator('.queue-preview');
  assert.equal(await trigger.textContent(),'');
  assert.equal(await trigger.getAttribute('aria-expanded'),'false');
  assert.equal(await preview.locator('a.upload-preview-link').getAttribute('href'),'/posts/fixture/1');
  assert.equal(await processing.locator('.upload-row-actions').getByRole('link',{name:'查看圖片',exact:true}).count(),0);
  assert.equal(await processing.getByRole('link',{name:'工作詳細',exact:true}).count(),1);
  const readTracks = async () => ({
    coarse: await coarse.first().evaluate(el=>el.getBoundingClientRect().height),
    fine: await fine.first().evaluate(el=>el.getBoundingClientRect().height),
    thumb: await preview.evaluate(el=>el.getBoundingClientRect().width),
  });
  assert.equal(await coarse.count(),5);
  assert.equal(await fine.count(),2);
  assert.equal(await fine.last().getAttribute('aria-label').then(value=>value?.includes('視覺分析')),true);
  assert.equal(await fine.first().getAttribute('class'),'process-track track-done');
  assert.equal(await fine.last().getAttribute('class'),'process-track track-active');
  await processing.getByText(/已終止 1\/2 步驟（仍可能展開）/).waitFor();
  assert.equal(await localRows.first().locator('.pipeline-steps .process-track').count(),0,'unobserved steps must not be fabricated');
  assert.equal(await processing.getByRole('button',{name:'處理步驟'}).count(),0);
  const compact = await readTracks();
  assert.ok(compact.coarse > compact.fine && compact.fine > 0);
  assert.ok(compact.thumb >= 56 && compact.thumb <= 72);
  const imageSource = await processing.locator('img').getAttribute('src');
  await trigger.focus();
  await page.keyboard.press('Enter');
  assert.equal(new URL(page.url()).pathname,'/upload','disclosure must not navigate');
  assert.equal(await processing.locator('.upload-details-toggle').getAttribute('aria-expanded'),'true');
  const enlarged = await readTracks();
  assert.ok(enlarged.coarse > compact.coarse && enlarged.fine > compact.fine && enlarged.coarse > enlarged.fine);
  assert.ok(enlarged.thumb >= 160 && enlarged.thumb <= 240, JSON.stringify(enlarged));
  assert.equal(await processing.locator('img').count(),1);
  assert.equal(await processing.locator('img').getAttribute('src'),imageSource,'expansion must reuse authorized media');
  assert.equal(await processing.getByRole('button',{name:'處理步驟'}).getAttribute('aria-expanded'),'true');
  await processing.locator('.information-disclosure-body:visible').getByText(/視覺分析 · HTTP 傳送/).waitFor();
  await processing.getByRole('button',{name:'識別資料'}).click();
  await processing.getByText(receipts[0].idempotency_key,{exact:true}).waitFor();
  await processing.getByRole('button',{name:'執行來源'}).click();
  await processing.getByText(/嘗試 1 · worker-vision/).waitFor();
  await processing.getByRole('button',{name:'診斷與操作限制'}).click();
  await processing.getByText(/收據僅供查閱/).waitFor();
  assert.equal(await page.locator('.upload-details-toggle[aria-expanded="true"]').count(),1);
  assert.equal(await processing.getByRole('link', {name:'查看圖片'}).getAttribute('href'),'/posts/fixture/1');
  assert.equal(await processing.getByRole('link', {name:'工作詳細'}).getAttribute('href'),`/jobs/${receipts[0].job_id}`);
  await page.setViewportSize({width:320,height:1750});
  assert.ok(await processing.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'expanded row must fit at 320px');
  const mobileExpanded = await readTracks();
  assert.ok(mobileExpanded.thumb >= 120 && mobileExpanded.thumb <= 200, JSON.stringify(mobileExpanded));
  await processing.screenshot({ path: output + '/upload-queue-expanded-mobile.png' });
  await page.setViewportSize({width:1440,height:1000});
  await processing.screenshot({ path: output + '/upload-queue-expanded-desktop.png' });
  await processing.getByRole('button',{name:'收合詳細'}).click();
  assert.deepEqual(await readTracks(),compact,'collapse restores compact tracks and preview');
  assert.equal(await processing.locator('.upload-row-details').isVisible(),false);
  assert.equal(await processing.getAttribute('data-motion-phase'),'collapsed','reduced motion settles without an animation lock');
  assert.equal(await processing.locator('.upload-details-toggle').getAttribute('aria-disabled'),null);
  const rejectedRow = recoveredRows.filter({hasText:'rejected.png'});
  await rejectedRow.getByRole('button',{name:'詳細資料',exact:true}).click();
  assert.equal(await rejectedRow.locator('img').count(),0,'expanded rejected upload must remain a placeholder');
  assert.equal(await rejectedRow.locator('.queue-preview a.upload-preview-link').count(),0,'placeholder must not become a media link');
  await rejectedRow.getByRole('button',{name:'收合詳細'}).click();
  const longRow = recoveredRows.filter({hasText:longFilename});
  await longRow.getByRole('button',{name:'詳細資料',exact:true}).click();
  await longRow.getByRole('button',{name:'識別資料'}).click();
  await longRow.locator('.upload-row-details').getByText(longFilename,{exact:true}).waitFor();
  await longRow.getByRole('button',{name:'收合詳細'}).click();

  // The tab selection itself is urgent; only the shared frame interpolates.
  // Rapid clicks must never be rejected or replayed after an animation delay.
  const filterTabs = page.getByRole('group',{name:'佇列篩選'});
  const tabIndicator = filterTabs.locator('.information-tab-indicator');
  const results = page.locator('.upload-filter-results');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await filterTabs.getByRole('button',{name:'待確認',exact:true}).click();
  assert.equal(await filterTabs.getByRole('button',{name:'待確認',exact:true}).getAttribute('aria-pressed'),'true');
  await filterTabs.getByRole('button',{name:'需注意',exact:true}).click();
  assert.equal(await filterTabs.getByRole('button',{name:'需注意',exact:true}).getAttribute('aria-pressed'),'true');
  await filterTabs.getByRole('button',{name:'全部',exact:true}).click();
  assert.equal(await filterTabs.getByRole('button',{name:'全部',exact:true}).getAttribute('aria-pressed'),'true');
  assert.equal(await filterTabs.locator('button[aria-disabled="true"], button:disabled').count(),0);
  assert.equal(await tabIndicator.count(),1);
  await page.waitForFunction(()=>document.querySelector('.upload-filter-results')?.getAttribute('aria-busy')==='false');
  await page.waitForFunction(()=>{
    const group=document.querySelector('.information-tabs[aria-label="佇列篩選"]');
    const button=group?.querySelector('button[aria-pressed="true"]');
    const frame=group?.querySelector('.information-tab-indicator');
    if(!button||!frame)return false;
    const a=button.getBoundingClientRect(), b=frame.getBoundingClientRect();
    return Math.abs(a.x-b.x)<1.5 && Math.abs(a.y-b.y)<1.5 && Math.abs(a.width-b.width)<1.5 && Math.abs(a.height-b.height)<1.5;
  });
  assert.equal(await results.locator('.upload-item').count(),7);
  assert.equal(await tabIndicator.evaluate(el=>getComputedStyle(el).pointerEvents),'none');

  // The main fixture above runs with reduced motion. Exercise real layout
  // animation separately, including rapid input while a single row is locked.
  const sampled = await processing.evaluate(async row => {
    const arrow = row.querySelector('.upload-details-toggle');
    const next = row.nextElementSibling;
    const initial = row.getBoundingClientRect().height;
    const nextTop = next.getBoundingClientRect().top - row.getBoundingClientRect().top;
    arrow.click();
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const heightAnimation = row.getAnimations().find(a=>a.effect?.getKeyframes().some(k=>k.height));
    if (!heightAnimation) throw new Error('Missing measured row height animation');
    const keyframes = heightAnimation.effect.getKeyframes();
    const goal = parseFloat(keyframes.at(-1).height);
    // Seek an actual intermediate frame, not a hardcoded CSS max-height.
    heightAnimation.currentTime = 140;
    const middle = row.getBoundingClientRect().height;
    const followingDelta = next.getBoundingClientRect().top - row.getBoundingClientRect().top - nextTop;
    const locked = arrow.getAttribute('aria-disabled') === 'true';
    const otherUnlocked = next.querySelector('.upload-details-toggle').getAttribute('aria-disabled') !== 'true';
    arrow.click(); // deliberately bypass Playwright's actionability wait
    await new Promise(resolve=>requestAnimationFrame(resolve));
    return { initial, middle, goal, followingDelta, locked, otherUnlocked, stillExpanded: arrow.getAttribute('aria-expanded') === 'true' };
  });
  assert.ok(sampled.middle > sampled.initial && sampled.middle < sampled.goal, JSON.stringify(sampled));
  assert.ok(Math.abs(sampled.followingDelta - (sampled.middle - sampled.initial)) <= 2, JSON.stringify(sampled));
  assert.ok(sampled.locked && sampled.otherUnlocked && sampled.stillExpanded, JSON.stringify(sampled));
  await page.waitForFunction(()=>document.querySelector('.upload-item[data-motion-phase="expanded"]')!==null);
  // Inner disclosures grow in normal flow, lock only their own toggle and
  // keep their collapsing content inert until the transition settles.
  const innerToggle = processing.getByRole('button',{name:'識別資料',exact:true});
  const inner = innerToggle.locator('..');
  await innerToggle.click();
  const disclosureOpening = await inner.evaluate(async section=>{
    const motion=section.querySelector('.information-disclosure-motion');
    const arrow=section.querySelector('.information-disclosure-button');
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const animation=motion.getAnimations().find(a=>a.transitionProperty==='grid-template-rows');
    if(!animation)throw new Error('Missing inner disclosure height transition');
    animation.currentTime=140;
    const middle=motion.getBoundingClientRect().height;
    const target=motion.querySelector('.information-disclosure-body').getBoundingClientRect().height;
    arrow.click();
    await new Promise(resolve=>requestAnimationFrame(resolve));
    return {middle,target,open:arrow.getAttribute('aria-expanded')==='true',locked:arrow.getAttribute('aria-disabled')==='true'};
  });
  assert.ok(disclosureOpening.middle>0 && disclosureOpening.middle<disclosureOpening.target && disclosureOpening.open && disclosureOpening.locked,JSON.stringify(disclosureOpening));
  await page.waitForFunction(()=>!document.querySelector('.information-disclosure-motion[data-moving="true"]'));
  await innerToggle.click();
  assert.equal(await inner.locator('.information-disclosure-body').evaluate(el=>el.inert),true);
  await page.waitForFunction(()=>!document.querySelector('.information-disclosure-motion[data-moving="true"]'));
  assert.equal(await inner.locator('.information-disclosure-body').isVisible(),false);
  const closing = await processing.evaluate(async row => {
    const arrow = row.querySelector('.upload-details-toggle');
    arrow.click();
    await new Promise(resolve=>requestAnimationFrame(resolve));
    const details = row.querySelector('.upload-row-details');
    const locked = arrow.getAttribute('aria-disabled') === 'true';
    const inert = details.inert && details.getAttribute('aria-hidden') === 'true';
    const phase = row.getAttribute('data-motion-phase');
    const animation = row.getAnimations().find(a=>a.effect?.getKeyframes().some(k=>k.height));
    if (!animation) throw new Error('Missing measured collapse animation');
    const frames = animation.effect.getKeyframes();
    const start = parseFloat(frames[0].height);
    const goal = parseFloat(frames.at(-1).height);
    animation.currentTime = 120;
    const middle = row.getBoundingClientRect().height;
    arrow.click();
    await new Promise(resolve=>requestAnimationFrame(resolve));
    return { locked, inert, phase, start, goal, middle, remainsCollapsed: arrow.getAttribute('aria-expanded') === 'false' };
  });
  assert.ok(closing.locked && closing.inert && closing.phase === 'collapsing' && closing.remainsCollapsed, JSON.stringify(closing));
  assert.ok(closing.start > closing.middle && closing.middle > closing.goal, JSON.stringify(closing));
  await page.waitForFunction(()=>!document.querySelector('.upload-item.is-transitioning'));
  assert.equal(await processing.locator('.upload-row-details').isVisible(),false);
  assert.equal(await processing.locator('.upload-details-toggle').getAttribute('aria-disabled'),null);
  assert.deepEqual(await readTracks(),compact);
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await tabIndicator.evaluate(el=>getComputedStyle(el).transitionDuration),'0s');

  await consent.check();
  const observeUpload = filename => page.waitForRequest(request => {
    const url = new URL(request.url());
    return request.method() === 'POST' && url.pathname === '/v1/uploads' && url.searchParams.get('filename') === filename;
  });
  await Promise.all([observeUpload('one.png'), observeUpload('two.png'), submit.click()]);
  await group.getByText('已確認送出 2 個項目。',{exact:true}).waitFor();
  await localRows.filter({hasText:'傳輸中'}).nth(1).waitFor();
  await assertRowGeometry(localRows, 1440, 2);
  assert.equal(await localRows.locator('img').count(),0);
  assert.equal(await localRows.getByRole('button',{name:'取消',exact:true}).count(),2);
  assert.equal(await localRows.getByRole('button',{name:/^移除 /}).count(),0);
  await queue.screenshot({ path: output + '/upload-queue-transferring.png' });
  await page.setViewportSize({width:320,height:900});
  await assertRowGeometry(localRows, 320, 2);
  await page.setViewportSize({width:1440,height:1000});
  const transferring = localRows.first();
  await transferring.getByRole('button',{name:'詳細資料',exact:true}).click();
  assert.ok(await transferring.evaluate(row=>{
    const rail=row.querySelector('.upload-row-selection').getBoundingClientRect();
    return rail.height >= row.getBoundingClientRect().height - 2;
  }),'expanded selection rail must extend along the row');
  await transferring.getByRole('button',{name:'診斷與操作限制'}).click();
  await transferring.getByText('檔案仍在傳輸中，請先取消。',{exact:true}).waitFor();
  await transferring.getByRole('button',{name:'收合詳細'}).click();
  assert.equal(uploads.length,2);
  assert.ok(uploads.every(u=>u.plan===ai&&u.external_transfer==='approve'));
  assert.equal(await consent.isChecked(),false);
  finishUploads();
  const failed=page.locator('.upload-item:not(.upload-receipt-item)').filter({hasText:'傳輸失敗'});
  await failed.nth(1).waitFor();
  await assertRowGeometry(localRows, 1440, 2);
  await page.setViewportSize({width:320,height:900});
  await assertRowGeometry(localRows, 320, 2);
  await page.setViewportSize({width:1440,height:1000});
  const sentCount=uploads.length;
  await failed.first().getByRole('button',{name:/移除 .*\.png/}).click();
  assert.equal(await failed.count(),1);
  await page.getByRole('button',{name:'清除已結束／失敗項目',exact:true}).click();
  assert.equal(await page.locator('.upload-item:not(.upload-receipt-item)').count(),0);
  assert.equal(uploads.length,sentCount,'local removal must not send another upload');
  assert.equal(await recoveredRows.count(),5,'local removal and clear must preserve receipts');
  const storedPreview = recoveredRows.filter({hasText:'processing.png'}).locator('.queue-preview a.upload-preview-link');
  await Promise.all([page.waitForURL(url=>url.pathname==='/posts/fixture/1'), storedPreview.click()]);
  assert.deepEqual(unexpectedWrites,[]);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('Upload confirmation and compact queue fixture passed.');
} finally { await browser.close(); }
