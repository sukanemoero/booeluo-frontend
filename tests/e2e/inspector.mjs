// Isolated regression: intercepted synthetic authorized data, never a real model call.
// Run against a built OFFLINE preview: corepack yarn node tests/e2e/inspector.mjs
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { orientedCropFixture } from './region-crop-fixture.mjs';
const origin=new URL(process.env.BOOELUO_E2E_BASE_URL??'http://127.0.0.1:3000');
if(!['127.0.0.1','localhost'].includes(origin.hostname)||origin.protocol!=='http:')throw new Error('Isolated local preview required.');
const browser=await chromium.launch({headless:true,...(process.env.BOOELUO_BROWSER_EXECUTABLE?{executablePath:process.env.BOOELUO_BROWSER_EXECUTABLE}:{})});
try{
  const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  const config=await(await context.request.get(new URL('/runtime-config.json',origin).href)).json();
  assert.equal(config.dataSource.mode,'offline');assert.equal(config.modules.analysis.enabled,true);
  const page=await context.newPage(),errors=[],writes=[],external=[],reads=[];
  page.setDefaultTimeout(10000);
  page.on('pageerror',e=>errors.push(e.message));
  const asset='00000000-0000-4000-8000-000000000001',snap='00000000-0000-4000-8000-000000000002',obs='00000000-0000-4000-8000-000000000003',other='00000000-0000-4000-8000-000000000004';
  const prov={observation_id:obs,source_kind:'model',source_ref:'vision-fixture'};
  const manyTags=Array.from({length:450},(_,i)=>({tag:'fixture_tag_'+i,namespace:'booru',state:'candidate',evidence:Array.from({length:16},()=>({...prov,score_kind:'uncalibrated',raw_score:0.314159}))}));
  const snapshot=revision=>({id:snap,asset_id:asset,revision,version:1,policy_version:'fixture',observation_ids:[obs],content:{caption:{...prov,text:'Snapshot adopted caption'},tags:[{tag:'night',namespace:'booru',state:'accepted_by_policy',evidence:[]}],tag_candidates:[{tag:'cold_light',namespace:'booru',state:'candidate',evidence:[]},{tag:'blue_bow',namespace:'general',state:'candidate',evidence:[]},{tag:'fixture_character',namespace:'character',state:'candidate',evidence:[]},...manyTags],suppressed_tags:[],entities:[],classifications:[{...prov,value:{taxonomy:'vision-taxonomy-v2',subject_input_artifact_id:other,domain:'illustration',understanding:{content_kind:'scene',real_person_count:'none',fictional_character_count:'one',facets:[{dimension:'appearance',state:'unknown',tags:[]},{dimension:'clothing',state:'present',tags:['black_dress']},{dimension:'actions',state:'absent',tags:[]},{dimension:'expression',state:'not_applicable',tags:[]},{dimension:'objects',state:'present',tags:[]}],impressions:[{kind:'atmosphere',description:'Quiet mood',tags:['quiet'],evidence_tags:['black_dress']}]},subject_analysis:{coverage:'visible',subjects:[{id:'s1',kind:'character',box:[10,20,300,400],facets:[{dimension:'appearance',state:'present',tags:['pink_hair']},{dimension:'clothing',state:'not_applicable',tags:[]},{dimension:'actions',state:'absent',tags:[]},{dimension:'expression',state:'unknown',tags:[]},{dimension:'objects',state:'present',tags:[]}]}],relations:[]}}}]}});
  const post={id:1,instance_id:'demo',tags:['white_hair','artist_name','night','untyped','x'.repeat(180)],tag_types:{white_hair:'general',artist_name:'artist',night:'general'},rating:'s',width:512,height:768,source:'fixture',processing:{asset_id:asset,revision:2},media:{sample:'/v1/booru/posts/1/media/sample'}};
  const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3iUAAAAASUVORK5CYII=','base64');
  const originalPath=`/v1/assets/${asset}/media/original`;
  const regionSet='00000000-0000-4000-8000-000000000005', region='00000000-0000-4000-8000-000000000006', outside='00000000-0000-4000-8000-000000000007';
  const relatedAsset='00000000-0000-4000-8000-000000000008',staleAsset='00000000-0000-4000-8000-000000000009';
  const edge1='00000000-0000-4000-8000-000000000010',edge2='00000000-0000-4000-8000-000000000011';
  const farAsset='00000000-0000-4000-8000-000000000020',farEdge='00000000-0000-4000-8000-000000000021';
  let originalMode='error';
  await page.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url()),p=url.pathname;
    if(url.origin!==origin.origin){external.push(url.origin);return route.abort();}
    const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
    if(p==='/runtime-config.json')return json({...config,dataSource:{mode:'live'}});
    if(p.startsWith('/v1/')&&req.method()!=='GET'){writes.push(p);return json({error:{code:'forbidden'}},403);}
    if(p.startsWith('/v1/'))reads.push(p);
    if(p===originalPath){
      if(originalMode==='error')return json({error:{code:'unavailable'}},503);
      if(originalMode==='mismatch')return route.fulfill({contentType:'image/png',body:pixel});
      return route.fulfill({contentType:'image/jpeg',body:orientedCropFixture});
    }
    if(p.includes('/media/'))return route.fulfill({contentType:'image/png',body:pixel});
    if(p==='/v1/booru/posts/1')return json(post);
    if(p==='/v1/booru/posts')return json({instance_id:'demo',page:1,has_more:false,posts:[post]});
    if(p===`/v1/assets/${asset}`)return json({id:asset,current_revision:2,generation:1,lifecycle:'active',revisions:[{revision:1,lifecycle:'superseded',storage:{state:'stored'}},{revision:2,lifecycle:'active',storage:{state:'stored'}}],links:{media_original:originalPath,media_sample:`/v1/assets/${asset}/media/sample`},attributes:{measurements:[{revision:2,oriented_width:60,oriented_height:80}]},tags:{booru:{tags:post.tags}}});
    const rev=Number(url.searchParams.get('revision')??2);
    if(p==='/v1/search/spaces')return json({spaces:[{id:'fixture',dimension:4,metric:'cosine',description:'fixture',members:[]}],rerank_profiles:[]});
    if(p===`/v1/assets/${asset}/relationships`)return json({asset_id:asset,asset_revision:2,analysis_state:'computed',next_cursor:null,relationships:[
      {id:farEdge,relation:'SIMILAR_VISUAL',direction:'outgoing',verdict:'candidate',algorithm:'visual-embedding:fixture',related_asset_id:farAsset,related_asset_revision:1,evidence:{score_kind:'distance',raw_score:0.487,rank:2}},
      {id:edge2,relation:'SIMILAR_VISUAL',direction:'outgoing',verdict:'candidate',algorithm:'visual-embedding:fixture',related_asset_id:staleAsset,related_asset_revision:1,evidence:{score_kind:'distance',raw_score:0.128,rank:1}},
      {id:edge1,relation:'SIMILAR_VISUAL',direction:'outgoing',verdict:'candidate',algorithm:'visual-embedding:fixture',related_asset_id:relatedAsset,related_asset_revision:1,evidence:{score_kind:'distance',raw_score:0.041,rank:0}},
    ]});
    if(p===`/v1/assets/${relatedAsset}`||p===`/v1/assets/${staleAsset}`){
      const id=p.split('/').at(-1),current=id===relatedAsset?1:2;
      return json({id,current_revision:current,generation:1,lifecycle:'active',revisions:[{revision:current,lifecycle:'active',storage:{state:'stored'}}],links:{media_preview:`/v1/assets/${id}/media/preview`,media_sample:`/v1/assets/${id}/media/sample`}});
    }
    if(p===`/v1/assets/${relatedAsset}/snapshot`)return json({...snapshot(rev),asset_id:relatedAsset});
    if(p===`/v1/assets/${asset}/snapshot`)return json(snapshot(rev));
    if(p===`/v1/assets/${asset}/observations`)return json({observations:[{id:other,asset_id:asset,revision:rev,kind:'caption',source_kind:'model',source_ref:'older-fixture',lifecycle:'active',value:{text:'Raw unadopted caption'},raw_score:.934216,score_kind:'uncalibrated'}]});
    if(p===`/v1/assets/${asset}/regions`)return json({region_sets:[{id:regionSet,asset_id:asset,revision:rev,detector_id:'fixture',outcome:'expanded',detected:true,source_width:60,source_height:80,regions:[
      {id:region,set_id:regionSet,label:'face',box:{x:30,y:0,w:30,h:40},score_kind:'none',output:null},
      {id:outside,set_id:regionSet,label:'outside',box:{x:55,y:0,w:30,h:40},score_kind:'none',output:{artifact_id:other,embedding_status:'not_approved'}},
    ]}]});
    if(p===`/v1/assets/${asset}/comparisons`)return json({comparison_runs:[],hidden_pairs:0});
    if(p===`/v1/assets/${asset}/transfer-approval`)return json({asset_id:asset,scope:'external_model',active:false});
    if(p.startsWith('/v1/')||p.startsWith('/health/'))return json({error:{code:'unavailable'}},503);
    return route.continue();
  });
  await page.goto(new URL('/posts/demo/1',origin).href);
  await page.getByRole('button',{name:'概覽',exact:true}).waitFor();
  await page.getByText('Snapshot adopted caption',{exact:true}).waitFor();
  assert.equal(await page.getByRole('navigation',{name:'圖片資訊分頁'}).getByRole('button').count(),7);
  assert.equal(reads.some(p=>p.endsWith('/observations')||p.endsWith('/regions')||p.endsWith('/comparisons')),false,'heavy evidence is lazy');
  await page.getByRole('button',{name:'標籤',exact:true}).click();
  const tags=page.locator('.tag-inspector');await tags.waitFor();
  await tags.getByRole('button',{name:'多選搜尋',exact:true}).click();
  await tags.getByRole('button',{name:'white_hair：未選取（切換）',exact:true}).click();
  await tags.getByRole('button',{name:'night：未選取（切換）',exact:true}).click();
  await tags.getByRole('button',{name:'night：包含（切換）',exact:true}).click();
  assert.equal(await tags.getByLabel('原生搜尋條件').inputValue(),'white_hair -night');
  await tags.getByLabel('篩選標籤').fill('white hair');assert.equal(await tags.locator('.tag-choice').count(),1);
  await page.getByRole('button',{name:'概覽',exact:true}).click();
  const inspector=page.getByTestId('analysis-inspector');await inspector.waitFor();
  await inspector.getByText('Snapshot adopted caption',{exact:true}).waitFor();
  await inspector.getByText('圖片摘要',{exact:true}).first().waitFor();
  await inspector.getByText('領域 / 媒材',{exact:true}).first().waitFor();
  assert.equal(await page.getByRole('navigation',{name:'圖片理解分頁'}).count(),0,'no nested tab strip');
  assert.equal(await inspector.getByText('Raw unadopted caption',{exact:true}).count(),0);
  assert.equal(await page.locator('.image-media img').isVisible(),true);
  await page.getByRole('button',{name:'結構',exact:true}).click();
  const structureFacets=inspector.locator('.inspector-facets > li');
  await structureFacets.getByText('black dress',{exact:true}).waitFor();
  assert.equal(await structureFacets.count(),1);
  assert.equal(await structureFacets.first().getAttribute('data-facet-dimension'),'clothing');
  assert.equal(await inspector.getByText(/未提供維度/).count(),0);
  assert.equal(await page.getByTestId('image-annotation-layer').count(),0);
  for(const width of [320,768,1440]){
    await page.setViewportSize({width,height:900});
    await page.getByRole('button',{name:'概覽',exact:true}).click({timeout:5000});
    await page.getByRole('button',{name:'結構',exact:true}).click({timeout:5000});
    await structureFacets.getByText('black dress',{exact:true}).waitFor();
    assert.equal(await structureFacets.count(),1);
    assert.equal(await page.locator('.viewer-route-frame:not([hidden])[inert]').count(),0);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  assert.equal(reads.some(p=>p.endsWith('/observations')||p.endsWith('/regions')||p.endsWith('/comparisons')),false);
  await page.getByRole('button',{name:'意境',exact:true}).click();
  await inspector.getByText('Quiet mood',{exact:true}).waitFor();
  await inspector.getByText('black dress',{exact:true}).waitFor();
  await page.getByRole('button',{name:'標籤',exact:true}).click();
  await inspector.getByText('cold light',{exact:true}).waitFor();
  const generalGroup=inspector.locator('.namespaced-tag-group[data-namespace="general"]');
  await generalGroup.getByText('blue bow',{exact:true}).waitFor();
  assert.equal(await generalGroup.getAttribute('data-tag-tone'),'general');
  assert.equal(await generalGroup.getByTitle('general:blue_bow').count(),1);
  const characterGroup=inspector.locator('.namespaced-tag-group[data-namespace="character"]');
  await characterGroup.getByText('fixture character',{exact:true}).waitFor();
  assert.notEqual(await generalGroup.locator('.inspector-chip').first().evaluate(e=>getComputedStyle(e).color),await characterGroup.locator('.inspector-chip').first().evaluate(e=>getComputedStyle(e).color));
  assert.equal(await inspector.getByText('general:blue_bow',{exact:true}).count(),0);
  assert.equal(await inspector.getByTestId('snapshot-tag-evidence-list').count(),0,'closed evidence must not mount its list');
  // Use the actual disclosure button for the candidate section; adopted list
  // and suppressed list must remain unmounted.
  const candidates=inspector.getByRole('button',{name:'逐標籤狀態與來源',exact:true}).last();
  await candidates.click();
  const list=inspector.getByTestId('snapshot-tag-evidence-list');
  await list.waitFor();
  assert.equal(await list.locator('ul.inspector-rows > li').count(),24);
  assert.equal(await list.getByText('0.314159',{exact:false}).count(),0);
  await list.getByRole('button',{name:/fixture_tag_0/}).click();
  await list.getByText(/0\.314159/).first().waitFor();
  await candidates.click();
  assert.equal(await list.count(),0,'closing unmounts the raw evidence tree');
  for(const label of ['概覽','結構','意境','標籤','概覽']){
    const button=page.getByRole('navigation',{name:'圖片資訊分頁'}).getByRole('button',{name:label,exact:true});
    await button.click();
    assert.equal(await button.getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('.viewer-route-frame:not([hidden])[inert]').count(),0,'visible route cannot remain inert');
  }
  assert.equal(reads.filter(p=>p===originalPath).length,0,'crop source is lazy until related view');
  originalMode='success';
  await page.getByRole('button',{name:'主體',exact:true}).click();
  const overlay=page.getByTestId('image-annotation-layer');
  await page.getByTestId('subject-coordinates').first().waitFor();
  assert.equal(await page.getByTestId('subject-coordinates').first().textContent(),'10, 20 → 300, 400 · 0–1000');
  await overlay.waitFor();assert.equal(await overlay.getAttribute('data-mode'),'subjects');
  const subjectFacets=page.getByTestId('subject-workspace').locator('.inspector-facets > li');
  await subjectFacets.getByText('pink hair',{exact:true}).waitFor();
  assert.equal(await subjectFacets.count(),1);
  assert.equal(await subjectFacets.first().getAttribute('data-facet-dimension'),'appearance');
  assert.equal(await page.getByTestId('subject-workspace').getByText(/未提供維度/).count(),0);
  await inspector.getByTestId('region-crop-preview').first().scrollIntoViewIfNeeded();
  await inspector.locator('canvas[data-ready="true"]').first().waitFor();
  await inspector.getByRole('button',{name:'聚焦 s1 的裁切預覽',exact:true}).click();
  assert.equal(await overlay.getByRole('button',{name:'定位 s1',exact:true}).getAttribute('aria-pressed'),'true');
  for(const width of [320,768,1440]){
    await page.setViewportSize({width,height:900});
    const image=await page.locator('.annotation-stage img').boundingBox(),layer=await overlay.boundingBox();
    assert.ok(image&&layer&&Math.abs(image.x-layer.x)<1&&Math.abs(image.y-layer.y)<1&&Math.abs(image.width-layer.width)<1&&Math.abs(image.height-layer.height)<1,'overlay must match displayed original');
    assert.ok(image.width>0&&Math.abs(image.width/image.height-60/80)<.02,'oriented aspect preserved');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'subject tab fits viewport');
  }
  await page.getByRole('button',{name:'概覽',exact:true}).click();
  assert.equal(await overlay.count(),0);
  originalMode='error';
  await page.getByRole('button',{name:'關聯',exact:true}).click();
  const strip=page.getByTestId('related-image-strip');
  const related=strip.locator('a[href="/asset/'+relatedAsset+'?revision=1"]');
  await related.locator('img').waitFor();
  assert.equal(await related.getByTestId('relationship-score').textContent(),'距離 0.041');
  assert.equal(await strip.locator('a[href="/asset/'+farAsset+'?revision=1"]').count(),0);
  assert.equal(reads.some(p=>p.startsWith('/v1/assets/'+farAsset)),false,'filter before metadata/media reads');
  assert.equal(await strip.locator('a').first().getAttribute('href'),'/asset/'+relatedAsset+'?revision=1');
  assert.ok(reads.includes('/v1/search/spaces'),'metric comes from existing catalog');
  const stale=strip.locator('a[href="/asset/'+staleAsset+'?revision=1"]');
  await stale.getByText('縮圖未確認',{exact:true}).waitFor();
  assert.equal(await stale.locator('img').count(),0);
  assert.equal(reads.some(p=>p.startsWith('/v1/assets/'+staleAsset+'/media/')),false);
  await related.click();
  const relatedViewer=page.getByRole('dialog',{name:'圖片瀏覽器'});
  await relatedViewer.waitFor();await relatedViewer.locator('.floating-image-viewport img').waitFor();
  assert.equal(new URL(page.url()).pathname,'/posts/demo/1');
  await relatedViewer.getByRole('button',{name:'關閉',exact:true}).click();
  await relatedViewer.waitFor({state:'detached'});
  const cropCard=inspector.locator('.region-crop-card').filter({hasText:'face'});
  await cropCard.getByTestId('region-coordinates').waitFor();
  assert.equal(await inspector.getByRole('heading',{name:'圖片比較',exact:true}).count(),0);
  await cropCard.getByTestId('region-crop-preview').scrollIntoViewIfNeeded();
  await cropCard.getByText('授權原圖載入失敗。',{exact:true}).waitFor();
  originalMode='oriented';
  await cropCard.getByRole('button',{name:'重試原圖',exact:true}).click();
  await overlay.waitFor();assert.equal(await overlay.getAttribute('data-mode'),'related');
  assert.equal(await overlay.locator('.annotation-box').count(),1,'out-of-bounds region cannot be marked');
  await cropCard.getByRole('button',{name:'聚焦 R1 的裁切預覽',exact:true}).click();
  assert.equal(await overlay.getByRole('button',{name:'定位 R1',exact:true}).getAttribute('aria-pressed'),'true');
  const canvas=cropCard.locator('canvas[data-ready="true"]');
  await canvas.waitFor();
  const drawn=await canvas.evaluate(c=>({width:c.width,height:c.height,pixel:[...c.getContext('2d').getImageData(15,20,1,1).data]}));
  assert.equal(drawn.width,30);assert.equal(drawn.height,40);
  assert.ok(drawn.pixel[0]>180&&drawn.pixel[1]<70&&drawn.pixel[2]<70&&drawn.pixel[3]===255,'EXIF-oriented crop must select the red quadrant');
  const sourceReads=reads.filter(p=>p===originalPath).length;
  await page.emulateMedia({reducedMotion:'no-preference'});
  await cropCard.getByRole('button',{name:'放大預覽',exact:true}).click();
  assert.equal(await cropCard.getAttribute('data-expanded'),'true','zoom changes state immediately');
  await cropCard.getByRole('button',{name:'縮小預覽',exact:true}).waitFor();
  const cropMotion=await cropCard.getByTestId('region-crop-preview').evaluate(el=>el.getAnimations().map(a=>a.effect?.getTiming().duration));
  assert.deepEqual(cropMotion,[200],'one transform on the existing crop preview');
  await cropCard.getByRole('button',{name:'縮小預覽',exact:true}).click();
  assert.equal(await cropCard.getAttribute('data-expanded'),'false','collapse does not wait for zoom animation');
  assert.ok(await cropCard.getByTestId('region-crop-preview').evaluate(el=>el.getAnimations().length<=1));
  await page.waitForTimeout(250);
  await canvas.waitFor();
  assert.equal(reads.filter(p=>p===originalPath).length,sourceReads,'enlarging reuses the source');
  const invalid=inspector.locator('.region-crop-card').filter({hasText:'outside'});
  await invalid.getByText('區域座標或原圖尺寸無效，或超過預覽限制。',{exact:true}).waitFor();
  assert.equal(await invalid.locator('canvas').count(),0);
  assert.equal(await invalid.getByRole('link',{name:'查看後端 Crop Artifact'}).count(),1);
  assert.equal(reads.some(p=>p.endsWith('/crop')),false,'no automatic backend crop read, even with artifact_id');
  await page.emulateMedia({reducedMotion:'no-preference'});
  const tabs=page.getByRole('navigation',{name:'圖片資訊分頁'});
  const panel=page.locator('.image-detail-content');
  await tabs.getByRole('button',{name:'概覽',exact:true}).click();
  await tabs.getByRole('button',{name:'概覽',exact:true}).focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await tabs.getByRole('button',{name:'結構',exact:true}).getAttribute('aria-pressed'),'true','arrow key selects immediately');
  assert.equal(await page.evaluate(()=>document.activeElement?.textContent),'結構');
  const nextMotion=await panel.evaluate(el=>el.getAnimations().map(a=>({delay:a.effect?.getTiming().delay,transform:a.effect?.getKeyframes()[0]?.transform})));
  assert.deepEqual(nextMotion,[{delay:150,transform:'translateX(8px)'}]);
  await page.keyboard.press('ArrowLeft');
  assert.equal(await tabs.getByRole('button',{name:'概覽',exact:true}).getAttribute('aria-pressed'),'true');
  const prevMotion=await panel.evaluate(el=>el.getAnimations().map(a=>({delay:a.effect?.getTiming().delay,transform:a.effect?.getKeyframes()[0]?.transform})));
  assert.deepEqual(prevMotion,[{delay:150,transform:'translateX(-8px)'}],'new tab cancels the previous scheduled slide');
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await panel.evaluate(el=>el.getAnimations().length),0);
  await page.keyboard.press('ArrowRight');
  assert.equal(await tabs.getByRole('button',{name:'結構',exact:true}).getAttribute('aria-pressed'),'true');
  assert.equal(await panel.evaluate(el=>el.getAnimations().length),0);
  await page.emulateMedia({reducedMotion:'no-preference'});
  // Synchronous actions do not wait for motion to settle.
  await tabs.getByRole('button',{name:'概覽',exact:true}).click();
  await tabs.getByRole('button',{name:'主體',exact:true}).click();
  await tabs.getByRole('button',{name:'概覽',exact:true}).click();
  assert.equal(await tabs.getByRole('button',{name:'概覽',exact:true}).getAttribute('aria-pressed'),'true');
  assert.equal(await overlay.count(),0);
  await page.waitForTimeout(350);
  assert.equal(await page.locator('.annotation-ghost').count(),0);
  assert.equal(await page.locator('.annotation-shade[data-dark="true"]').count(),0);
  await tabs.getByRole('button',{name:'主體',exact:true}).click();
  await overlay.waitFor();
  await page.waitForFunction(()=>document.querySelector('[data-testid="image-annotation-layer"]')?.getAttribute('data-revealed')==='true');
  assert.equal(await page.locator('.annotation-shade').getAttribute('data-dark'),'true');
  await tabs.getByRole('button',{name:'概覽',exact:true}).click();
  assert.equal(await overlay.count(),0,'leaving immediately removes interactive boxes');
  await page.waitForTimeout(250);
  assert.equal(await page.locator('.annotation-stage').count(),0);
  await page.emulateMedia({reducedMotion:'reduce'});
  originalMode='mismatch';
  await page.getByRole('button',{name:'概覽',exact:true}).click();
  assert.equal(await inspector.locator('canvas').count(),0,'leaving the view releases canvases');
  await page.getByRole('button',{name:'關聯',exact:true}).click();
  await cropCard.getByText('原圖尺寸與 oriented source 不一致，不進行裁切。',{exact:true}).waitFor();
  assert.equal(await inspector.locator('canvas').count(),0);
  assert.equal(reads.some(p=>p.endsWith('/observations')),false,'raw observations remain lazy');
  await page.getByRole('button',{name:'證據與詳細資料',exact:true}).click();
  const evidence=inspector.getByRole('button',{name:/Raw unadopted caption/});await evidence.waitFor();
  assert.ok(!(await inspector.innerText()).includes('0.934216'));
  await evidence.click();await inspector.getByText(/0\.934216/).waitFor();
  for(const width of [320,390,768,1024,1440]){await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`Inspector overflow at ${width}px`);}
  const originalReadsBeforeHistory=reads.filter(p=>p===originalPath).length;
  await page.goto(new URL(`/asset/${asset}?revision=1`,origin).href);
  await page.getByText('歷史版本不顯示目前媒體。',{exact:true}).waitFor();assert.equal(await page.locator('.image-media img').count(),0);
  const historical=page.getByTestId('analysis-inspector');
  await page.getByRole('button',{name:'關聯',exact:true}).click();
  await historical.getByText('無可用的相同 Revision 授權原圖。',{exact:true}).waitFor();
  assert.equal(await historical.locator('canvas').count(),0);
  assert.equal(reads.filter(p=>p===originalPath).length,originalReadsBeforeHistory,'historical revisions cannot read current original for crops');
  assert.equal(reads.some(p=>p.endsWith('/crop')),false);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto(new URL('/posts',origin).href);
  await page.locator('.post-card[data-viewer-key]').first().click();
  const viewer=page.getByRole('dialog',{name:'圖片瀏覽器'});await viewer.waitFor();
  await viewer.getByRole('link',{name:'完整圖片資訊',exact:true}).click();
  await page.getByRole('navigation',{name:'圖片資訊分頁'}).waitFor();
  assert.equal(await page.locator('dialog[open]').count(),0,'viewer releases modal lock before detail');
  assert.equal(await page.locator('.viewer-route-frame:not([hidden])[inert]').count(),0);
  await page.getByRole('navigation',{name:'圖片資訊分頁'}).getByRole('button',{name:'意境',exact:true}).click();
  assert.deepEqual(writes,[]);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('Image inspector fixture passed. No real backend or provider call was forwarded.');
}finally{await browser.close();}
