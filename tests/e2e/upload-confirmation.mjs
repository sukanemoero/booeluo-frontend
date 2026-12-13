// Isolated intercepted Live Mode fixture; no real backend or private media.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const origin = new URL(process.env.BOOELUO_E2E_BASE_URL ?? 'http://127.0.0.1:3000');
if (!['127.0.0.1','localhost'].includes(origin.hostname) || origin.protocol !== 'http:') throw new Error('Isolated local preview required.');
const browser = await chromium.launch({headless:true,...(process.env.BOOELUO_BROWSER_EXECUTABLE?{executablePath:process.env.BOOELUO_BROWSER_EXECUTABLE}:{})});
try {
  const context = await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce',serviceWorkers:'block'});
  const config = await (await context.request.get(new URL('/runtime-config.json',origin).href)).json();
  assert.equal(config.dataSource.mode,'offline');
  const page=await context.newPage();
  const uploads=[], external=[], unexpectedWrites=[], errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const ai='p2-semantic-v6', storage='p1-storage-v2';
  const catalog={enabled:true,capabilities:[],default_plan:storage,plans:[{version:storage,ai:false,available:true},{version:ai,ai:true,available:true}]};
  await page.route('**/*',route=>{
    const request=route.request(),url=new URL(request.url()),p=url.pathname;
    if(url.origin!==origin.origin){external.push(url.origin);return route.abort();}
    const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
    if(p==='/runtime-config.json')return json({...config,dataSource:{mode:'live'},modules:{...config.modules,upload:{...config.modules.upload,enabled:true},analysis:{...config.modules.analysis,enabled:true}}});
    if(p==='/v1/system/ai')return json(catalog);
    if(p==='/v1/uploads'&&request.method()==='POST'){
      uploads.push(Object.fromEntries(url.searchParams));
      return json({error:{code:'forbidden',message:'Fixture blocks storage'}},403);
    }
    if(p==='/v1/uploads')return json({receipts:[],next_cursor:null});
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
  assert.equal(await page.locator('.upload-item').count(),1);
  await consent.check();
  await add('two.png');
  assert.equal(await page.locator('.global-upload').count(), 0, 'queue shortcut must not cover its own workspace controls');
  assert.equal(await consent.isChecked(),false);
  await consent.check();
  await plan.selectOption(storage);
  assert.equal(await consent.count(),0);
  await plan.selectOption(ai);
  assert.equal(await consent.isChecked(),false);
  for(const width of [768,390,320]){
    await page.setViewportSize({width,height:900});
    assert.ok(await group.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'submit group must not overflow');
    assert.ok(await consent.isVisible());
    assert.ok(await submit.isVisible());
  }
  await page.setViewportSize({width:1440,height:1000});
  const output = '.artifacts/frontend-ux';
  await mkdir(output, { recursive: true });
  await page.screenshot({ path: output + '/upload-confirmation.png', fullPage: true });
  await consent.check();
  await Promise.all([page.waitForRequest(r=>r.method()==='POST'&&new URL(r.url()).pathname==='/v1/uploads'),submit.click()]);
  await group.getByText('已確認送出 2 個項目。',{exact:true}).waitFor();
  assert.ok(uploads.length>=1);
  assert.ok(uploads.every(u=>u.plan===ai&&u.external_transfer==='approve'));
  assert.equal(await consent.isChecked(),false);
  const failed=page.locator('.upload-item:not(.upload-receipt-item)').filter({hasText:'傳輸失敗'});
  await failed.nth(1).waitFor();
  const sentCount=uploads.length;
  await failed.first().getByRole('button',{name:/移除 .*\.png/}).click();
  assert.equal(await failed.count(),1);
  await page.getByRole('button',{name:'清除已結束／失敗項目',exact:true}).click();
  assert.equal(await page.locator('.upload-item:not(.upload-receipt-item)').count(),0);
  assert.equal(uploads.length,sentCount,'local removal must not send another upload');
  assert.deepEqual(unexpectedWrites,[]);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('Upload confirmation fixture passed: adjacency, deferred consent validation, focus, batch reset, plan reset and responsive layout.');
} finally { await browser.close(); }
