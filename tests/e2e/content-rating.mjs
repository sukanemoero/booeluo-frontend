// Isolated fixture scenario: no real backend, image collection or provider call.
// Run against the built Offline Mode preview.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const origin = new URL(process.env.BOOELUO_E2E_BASE_URL ?? 'http://127.0.0.1:3000');
if (!['127.0.0.1','localhost'].includes(origin.hostname) || origin.protocol !== 'http:') throw new Error('Isolated local preview required.');
const browser = await chromium.launch({headless:true,...(process.env.BOOELUO_BROWSER_EXECUTABLE?{executablePath:process.env.BOOELUO_BROWSER_EXECUTABLE}:{})});
try {
  const context = await browser.newContext({viewport:{width:1280,height:900},reducedMotion:'reduce'});
  const config = await (await context.request.get(new URL('/runtime-config.json',origin).href)).json();
  assert.equal(config.dataSource.mode,'offline');
  const page = await context.newPage();
  const writes=[], external=[], errors=[];
  page.on('pageerror', e=>errors.push(e.message));
  const asset='00000000-0000-4000-8000-000000000001';
  const post=(id,nsfw)=>({id,instance_id:'demo',tags:['landscape'],rating:'s',width:1,height:1,status:'active',change:1,
    processing:{asset_id:asset,revision:1,...(nsfw?{metadata:{nsfw}}:{})},
    media:{preview:`/v1/booru/posts/${id}/media/preview`,sample:`/v1/booru/posts/${id}/media/sample`,original:`/v1/booru/posts/${id}/media/original`}});
  const rating=(rating,analysis_state,detail_state)=>({rating,analysis_state,detail_state,schema_version:1});
  const posts=[post(1,rating('explicit','succeeded','failed')),post(2,rating('general','not_started','not_started')),post(3,rating('sensitive','succeeded','skipped')),post(4,null)];
  const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3iUAAAAASUVORK5CYII=','base64');
  await page.route('**/*', route=>{
    const req=route.request(),url=new URL(req.url()),p=url.pathname;
    if(url.origin!==origin.origin){external.push(url.origin);return route.abort();}
    const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
    if(p==='/runtime-config.json')return json({...config,dataSource:{mode:'live'}});
    if(p.startsWith('/v1/')&&req.method()!=='GET'){writes.push(p);return json({error:{code:'forbidden'}},403);}
    if(p.includes('/media/'))return route.fulfill({contentType:'image/png',body:pixel});
    if(p==='/v1/booru/posts')return json({instance_id:'demo',page:1,has_more:false,posts});
    const detail=/^\/v1\/booru\/posts\/(\d+)$/.exec(p);
    if(detail)return json(posts.find(x=>x.id===Number(detail[1]))??{},posts.some(x=>x.id===Number(detail[1]))?200:404);
    if(p==='/v1/booru/pools/1')return json({id:1,name:'Fixture',page:1,post_count:posts.length,posts});
    if(p.startsWith('/v1/')||p.startsWith('/health/'))return json({error:{code:'unavailable'}},503);
    return route.continue();
  });
  await page.goto(new URL('/posts',origin).href);
  const selector=page.getByLabel('圖庫 AI 分級顯示',{exact:true});
  const cards=page.locator('.post-card');
  await cards.nth(3).waitFor();
  assert.equal(await selector.inputValue(),'show');
  assert.equal(await cards.count(),4);
  assert.equal(await cards.locator('img').count(),4);
  assert.match(await cards.nth(0).innerText(),/Explicit.*細部分類失敗/);
  assert.match(await cards.nth(1).innerText(),/尚未分析/);
  assert.match(await cards.nth(3).innerText(),/未提供/);
  await selector.selectOption('conceal_high');
  await cards.nth(0).getByTestId('concealed-media').waitFor();
  assert.equal(await cards.locator('img').count(),3);
  await selector.selectOption('conceal_unrated');
  await cards.nth(3).getByTestId('concealed-media').waitFor();
  assert.equal(await cards.count(),4);
  assert.equal(await cards.locator('img').count(),1);
  await cards.nth(0).click();
  await page.locator('.image-media').getByTestId('concealed-media').waitFor();
  assert.equal(await selector.inputValue(),'conceal_unrated');
  assert.equal(await page.locator('.image-media img').count(),0);
  assert.equal(await page.getByRole('link',{name:'開啟原圖'}).count(),0);
  await selector.selectOption('show');
  await page.locator('.image-media img').waitFor();
  assert.equal(await page.getByRole('link',{name:'開啟原圖'}).count(),1);
  await page.getByRole('button',{name:'詳細資料',exact:true}).click();
  await page.getByText('AI Content Rating',{exact:true}).waitFor();
  await selector.selectOption('conceal_high');
  await page.locator('.image-media').getByTestId('concealed-media').waitFor();
  await page.reload();
  await page.locator('.image-media img').waitFor();
  assert.equal(await selector.inputValue(),'show');
  await page.goto(new URL('/pools/1',origin).href);
  await cards.nth(3).waitFor();
  await selector.selectOption('conceal_high');
  await cards.nth(0).getByTestId('concealed-media').waitFor();
  assert.equal(await cards.count(),4);
  assert.equal(await cards.locator('img').count(),3);
  assert.deepEqual(writes,[]);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('Content rating fixture passed: default visibility, preference, concealment, pool and legacy metadata.');
} finally { await browser.close(); }
