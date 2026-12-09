// Isolated regression: intercepted synthetic authorized data, never a real model call.
// Run against a built OFFLINE preview: corepack yarn node tests/e2e/inspector.mjs
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const origin=new URL(process.env.BOOELUO_E2E_BASE_URL??'http://127.0.0.1:3000');
if(!['127.0.0.1','localhost'].includes(origin.hostname)||origin.protocol!=='http:')throw new Error('Isolated local preview required.');
const browser=await chromium.launch({headless:true,...(process.env.BOOELUO_BROWSER_EXECUTABLE?{executablePath:process.env.BOOELUO_BROWSER_EXECUTABLE}:{})});
try{
  const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  const config=await(await context.request.get(new URL('/runtime-config.json',origin).href)).json();
  assert.equal(config.dataSource.mode,'offline');assert.equal(config.modules.analysis.enabled,true);
  const page=await context.newPage(),errors=[],writes=[],external=[],reads=[];
  page.on('pageerror',e=>errors.push(e.message));
  const asset='00000000-0000-4000-8000-000000000001',snap='00000000-0000-4000-8000-000000000002',obs='00000000-0000-4000-8000-000000000003',other='00000000-0000-4000-8000-000000000004';
  const prov={observation_id:obs,source_kind:'model',source_ref:'vision-fixture'};
  const snapshot=revision=>({id:snap,asset_id:asset,revision,version:1,policy_version:'fixture',observation_ids:[obs],content:{caption:{...prov,text:'Snapshot adopted caption'},tags:[{tag:'night',namespace:'booru',state:'accepted_by_policy',evidence:[]}],tag_candidates:[{tag:'cold_light',namespace:'booru',state:'candidate',evidence:[]}],suppressed_tags:[],entities:[],classifications:[{...prov,value:{taxonomy:'vision-taxonomy-v2',domain:'illustration',understanding:{content_kind:'scene',real_person_count:'none',fictional_character_count:'one',facets:[{dimension:'appearance',state:'unknown',tags:[]},{dimension:'clothing',state:'present',tags:['black_dress']}],impressions:[{kind:'atmosphere',description:'Quiet mood',tags:['quiet'],evidence_tags:['black_dress']}]},subject_analysis:{coverage:'visible',subjects:[{id:'s1',kind:'character',box:[10,20,300,400],facets:[]}],relations:[]}}}]}});
  const post={id:1,instance_id:'demo',tags:['white_hair','artist_name','night','untyped','x'.repeat(180)],tag_types:{white_hair:'general',artist_name:'artist',night:'general'},rating:'s',width:512,height:768,source:'fixture',processing:{asset_id:asset,revision:2},media:{sample:'/v1/booru/posts/1/media/sample'}};
  const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3iUAAAAASUVORK5CYII=','base64');
  await page.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url()),p=url.pathname;
    if(url.origin!==origin.origin){external.push(url.origin);return route.abort();}
    const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
    if(p==='/runtime-config.json')return json({...config,dataSource:{mode:'live'}});
    if(p.startsWith('/v1/')&&req.method()!=='GET'){writes.push(p);return json({error:{code:'forbidden'}},403);}
    if(p.startsWith('/v1/'))reads.push(p);
    if(p.includes('/media/'))return route.fulfill({contentType:'image/png',body:pixel});
    if(p==='/v1/booru/posts/1')return json(post);
    if(p==='/v1/booru/posts')return json({instance_id:'demo',page:1,has_more:false,posts:[post]});
    if(p===`/v1/assets/${asset}`)return json({id:asset,current_revision:2,generation:1,lifecycle:'active',revisions:[{revision:1,lifecycle:'superseded',storage:{state:'stored'}},{revision:2,lifecycle:'active',storage:{state:'stored'}}],links:{media_sample:`/v1/assets/${asset}/media/sample`},tags:{booru:{tags:post.tags}}});
    const rev=Number(url.searchParams.get('revision')??2);
    if(p===`/v1/assets/${asset}/snapshot`)return json(snapshot(rev));
    if(p===`/v1/assets/${asset}/observations`)return json({observations:[{id:other,asset_id:asset,revision:rev,kind:'caption',source_kind:'model',source_ref:'older-fixture',lifecycle:'active',value:{text:'Raw unadopted caption'},raw_score:.934216,score_kind:'uncalibrated'}]});
    if(p===`/v1/assets/${asset}/regions`)return json({region_sets:[]});
    if(p===`/v1/assets/${asset}/comparisons`)return json({comparison_runs:[],hidden_pairs:0});
    if(p===`/v1/assets/${asset}/transfer-approval`)return json({asset_id:asset,scope:'external_model',active:false});
    if(p.startsWith('/v1/')||p.startsWith('/health/'))return json({error:{code:'unavailable'}},503);
    return route.continue();
  });
  await page.goto(new URL('/posts/demo/1',origin).href);
  const tags=page.locator('.tag-inspector');await tags.waitFor();
  assert.equal(reads.some(p=>p.endsWith('/snapshot')),false,'analysis read before explicit view');
  await tags.getByRole('button',{name:'多選搜尋',exact:true}).click();
  await tags.getByRole('button',{name:'white_hair：未選取（切換）',exact:true}).click();
  await tags.getByRole('button',{name:'night：未選取（切換）',exact:true}).click();
  await tags.getByRole('button',{name:'night：包含（切換）',exact:true}).click();
  assert.equal(await tags.getByLabel('原生搜尋條件').inputValue(),'white_hair -night');
  await tags.getByLabel('篩選標籤').fill('white hair');assert.equal(await tags.locator('.tag-choice').count(),1);
  await page.getByRole('button',{name:'圖片理解',exact:true}).click();
  const inspector=page.getByTestId('analysis-inspector');await inspector.waitFor();
  await inspector.getByText('Snapshot adopted caption',{exact:true}).waitFor();
  assert.equal(await inspector.getByText('Raw unadopted caption',{exact:true}).count(),0);
  assert.equal(await page.locator('.image-media img').isVisible(),true);
  await inspector.getByRole('button',{name:'結構與主體',exact:true}).click();
  await inspector.getByText('不確定',{exact:true}).first().waitFor();
  await inspector.getByText(/未提供維度/).first().waitFor();
  await inspector.getByRole('button',{name:'意境',exact:true}).click();
  await inspector.getByText('Quiet mood',{exact:true}).waitFor();
  await inspector.getByRole('button',{name:/支持線索/}).click();
  await inspector.getByText('black dress',{exact:true}).waitFor();
  await inspector.getByRole('button',{name:'標籤',exact:true}).click();
  await inspector.getByText('booru:cold_light',{exact:true}).waitFor();
  await inspector.getByRole('button',{name:'證據與詳細資料',exact:true}).click();
  const evidence=inspector.getByRole('button',{name:/Raw unadopted caption/});await evidence.waitFor();
  assert.ok(!(await inspector.innerText()).includes('0.934216'));
  await evidence.click();await inspector.getByText(/0\.934216/).waitFor();
  for(const width of [320,390,768,1024,1440]){await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`Inspector overflow at ${width}px`);}
  await page.goto(new URL(`/asset/${asset}?revision=1`,origin).href);
  await page.getByText('歷史版本不顯示目前媒體。',{exact:true}).waitFor();assert.equal(await page.locator('.image-media img').count(),0);
  assert.deepEqual(writes,[]);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('Image inspector fixture passed. No real backend or provider call was forwarded.');
}finally{await browser.close();}
