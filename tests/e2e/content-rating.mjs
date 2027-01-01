// Isolated fixture scenario: no real backend, image collection or provider call.
// Run against the built Offline Mode preview.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const origin = new URL(process.env.BOOELUO_E2E_BASE_URL ?? 'http://127.0.0.1:3000');
if (!['127.0.0.1','localhost'].includes(origin.hostname) || origin.protocol !== 'http:') throw new Error('Isolated local preview required.');
const browser = await chromium.launch({headless:true,...(process.env.BOOELUO_BROWSER_EXECUTABLE?{executablePath:process.env.BOOELUO_BROWSER_EXECUTABLE}:{})});
try {
  const context = await browser.newContext({viewport:{width:1280,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
  const config = await (await context.request.get(new URL('/runtime-config.json',origin).href)).json();
  assert.equal(config.dataSource.mode,'offline');
  const page = await context.newPage();
  const writes=[], external=[], errors=[], mediaReads=[], analysisReads=[];
  page.on('pageerror', e=>errors.push(e.message));
  const asset=id=>`00000000-0000-4000-8000-${String(id).padStart(12,'0')}`;
  const post=(id,nsfw,extra={})=>({id,instance_id:'demo',tags:['landscape'],rating:'s',width:1,height:1,status:'active',change:1,
    processing:{asset_id:asset(id),revision:1,...(nsfw?{metadata:{nsfw}}:{})},
    media:{preview:`/v1/booru/posts/${id}/media/preview`,sample:`/v1/booru/posts/${id}/media/sample`,original:`/v1/booru/posts/${id}/media/original`},...extra});
  const rating=(rating,analysis_state,detail_state)=>({rating,analysis_state,detail_state,schema_version:1});
  const explicit=rating('explicit','succeeded','failed');
  const general=rating('general','succeeded','skipped');
  const posts=[post(1,explicit),post(2,rating('general','not_started','not_started')),post(3,rating('sensitive','succeeded','skipped')),
    post(4,null),post(5,general,{rating:'e'}),post(6,rating('questionable','succeeded','succeeded')),
    post(7,rating('general','failed','not_started')),post(8,{...general,schema_version:2}),post(9,explicit,{media_restricted:'quarantined'})];
  // #2 has neither a usable AI grade nor a native grade. #4, #7 and #8 are native S.
  posts[1].rating=null;
  const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3iUAAAAASUVORK5CYII=','base64');
  let holdSample=null,holdPosts=null;
  await page.route('**/*', async route=>{
    const req=route.request(),url=new URL(req.url()),p=url.pathname;
    if(url.origin!==origin.origin){external.push(url.origin);return route.abort();}
    const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
    if(p==='/runtime-config.json')return json({...config,dataSource:{mode:'live'}});
    if(p.startsWith('/v1/')&&req.method()!=='GET'){writes.push(p);return json({error:{code:'forbidden'}},403);}
    if(p.startsWith('/v1/assets/'))analysisReads.push(p);
    if(p.includes('/media/')){mediaReads.push(p);if(p==='/v1/booru/posts/4/media/sample'&&holdSample)await holdSample;return p.startsWith('/v1/booru/posts/9/')?json({error:{code:'forbidden'}},403):route.fulfill({contentType:'image/png',body:pixel});}
    if(p==='/v1/booru/posts'){if(holdPosts)await holdPosts;return json({instance_id:'demo',page:1,has_more:false,posts});}
    const detail=/^\/v1\/booru\/posts\/(\d+)$/.exec(p);
    if(detail)return json(posts.find(x=>x.id===Number(detail[1]))??{},posts.some(x=>x.id===Number(detail[1]))?200:404);
    if(p==='/v1/booru/pools/1')return json({id:1,name:'Fixture',page:1,post_count:posts.length,posts});
    if(p.startsWith('/v1/')||p.startsWith('/health/'))return json({error:{code:'unavailable'}},503);
    return route.continue();
  });
  await page.goto(new URL('/posts',origin).href);
  const selector=page.locator('.viewer-route-frame:not([hidden])').getByLabel('成人內容顯示',{exact:true});
  // Use SPA navigation; a full reload intentionally resets this memory-only preference.
  const settingsRadio=mode=>page.locator('.viewer-route-frame:not([hidden]) input[name="rating-display"][value="'+mode+'"]');
  async function setFromSettings(mode){
    const previous=page.url();
    await page.locator('.sidebar a[href="/settings"]').click();
    await page.waitForURL('**/settings');
    await settingsRadio(mode).check();
    assert.equal(await settingsRadio(mode).isChecked(),true);
    await page.goBack();
    await page.waitForURL(previous);
  }
  const cards=page.locator('.post-card');
  await cards.nth(8).waitFor();
  assert.equal(await selector.inputValue(),'show');
  assert.equal(await cards.count(),9);
  assert.equal(await cards.locator('img').count(),8);
  // Reduced motion preserves the static visual contract and exact grade mapping.
  assert.deepEqual(await cards.locator('.rating-thumbnail').evaluateAll(nodes=>nodes.map(node=>node.dataset.placeholderRating)),['explicit','unknown','sensitive','unknown','general','questionable','unknown','unknown','unknown']);
  const presentation=await cards.nth(4).locator('.rating-thumbnail').evaluate(node=>{
    const tint=node.querySelector('.rating-placeholder-tint'),img=node.querySelector('img');
    return {opacity:getComputedStyle(tint).opacity,inset:getComputedStyle(img).top,color:getComputedStyle(tint).backgroundColor};
  });
  assert.deepEqual(presentation,{opacity:'0.1',inset:'5px',color:'rgb(134, 201, 108)'});
  const order=await cards.evaluateAll(nodes=>nodes.map(node=>node.getAttribute('href')));
  const labels=await cards.getByTestId('content-rating').allTextContents();
  assert.match(labels[0],/Explicit.*細部分類失敗/);
  assert.match(labels[1],/尚未分析/);
  assert.match(labels[2],/Sensitive/);
  assert.match(labels[3],/未提供/);
  assert.equal(labels[4],'AI：General');
  assert.match(labels[5],/Questionable/);
  assert.match(labels[6],/分析失敗/);
  assert.match(labels[7],/未提供/);
  assert.match(labels[8],/未提供/);
  assert.equal(await page.locator('form.toolbar').getByLabel('成人內容顯示',{exact:true}).count(),1);
  await setFromSettings('conceal_high');
  assert.equal(await selector.inputValue(),'conceal_high');
  await cards.nth(0).getByTestId('concealed-media').waitFor();
  await cards.nth(5).getByTestId('concealed-media').waitFor();
  assert.equal(await cards.locator('img').count(),5);
  // Native E still blocks media even though the independent AI badge reports General.
  assert.equal(await cards.nth(4).locator('img').count(),0);
  assert.equal(await cards.nth(4).getByTestId('concealed-media').count(),1);
  await selector.selectOption('conceal_unrated');
  await cards.nth(1).getByTestId('concealed-media').waitFor();
  assert.equal(await cards.count(),9);
  assert.equal(await cards.locator('img').count(),4);
  for(const i of [2,3,6,7])assert.equal(await cards.nth(i).locator('img').count(),1);
  assert.deepEqual(await cards.evaluateAll(nodes=>nodes.map(node=>node.getAttribute('href'))),order);
  await cards.nth(0).click();
  const viewer=page.getByRole('dialog',{name:'圖片瀏覽器'});
  await viewer.getByTestId('viewer-concealed').waitFor();
  assert.equal(await viewer.locator('img').count(),0);
  assert.equal(await viewer.getByRole('button',{name:/Hard Delete/}).isDisabled(),true);
  assert.equal(await viewer.getByRole('button',{name:/Soft Delete/}).isDisabled(),true);
  await viewer.getByRole('button',{name:'下一張',exact:true}).click();
  await viewer.getByRole('heading',{name:'#2',exact:true}).waitFor();
  await viewer.getByTestId('viewer-concealed').waitFor();
  await viewer.press('ArrowLeft');
  await viewer.getByRole('heading',{name:'#1',exact:true}).waitFor();
  await viewer.getByTestId('viewer-concealed').waitFor();
  await viewer.getByRole('button',{name:'關閉',exact:true}).click();
  assert.equal(await cards.nth(0).evaluate(node=>document.activeElement===node),true);
  assert.deepEqual(await cards.evaluateAll(nodes=>nodes.map(node=>node.getAttribute('href'))),order);
  await cards.nth(0).click();
  await viewer.getByRole('link',{name:'完整圖片資訊'}).click();
  const media=page.locator('.image-media');
  await media.getByTestId('concealed-media').waitFor();
  assert.equal(await selector.count(),0,'image detail has no preference selector');
  assert.equal(await media.locator('img').count(),0);
  assert.equal(await page.getByRole('link',{name:'開啟原圖'}).count(),0);
  assert.equal(mediaReads.some(p=>/\/posts\/1\/media\/(sample|original)$/.test(p)),false);
  await setFromSettings('show');
  await media.locator('img[data-ready="true"]').waitFor();
  assert.equal(await selector.count(),0);
  assert.equal(await page.getByRole('link',{name:'開啟原圖'}).count(),1);
  await page.getByRole('button',{name:'證據與詳細資料',exact:true}).click();
  await page.getByText('AI Content Rating',{exact:true}).waitFor();
  await setFromSettings('conceal_high');
  await media.getByTestId('concealed-media').waitFor();
  // Simulate the backend publishing a newer snapshot for the same revision.
  // Explicit read-only reload observes the new grade without a mutation.
  posts[0]=post(1,general);
  await page.locator('.image-workspace-toolbar').getByRole('button',{name:'重新讀取',exact:true}).click();
  await page.locator('.image-inspector .inspector-heading').getByText('AI：General',{exact:true}).waitFor();
  await media.locator('img[data-ready="true"]').waitFor();
  assert.equal(await selector.count(),0);
  posts[0]=post(1,{...rating('questionable','succeeded','succeeded'),categories:['sexual_suggestiveness']});
  await page.locator('.image-workspace-toolbar').getByRole('button',{name:'重新讀取',exact:true}).click();
  await media.getByTestId('concealed-media').waitFor();
  await page.getByRole('button',{name:'標籤',exact:true}).click();
  await page.getByTestId('content-rating-details').getByText('sexual_suggestiveness',{exact:true}).waitFor();
  assert.equal(await page.getByTestId('content-rating-details').getByText('landscape',{exact:true}).count(),0);
  posts[0]=post(1,explicit);
  await page.locator('.image-workspace-toolbar').getByRole('button',{name:'重新讀取',exact:true}).click();
  await media.getByTestId('concealed-media').waitFor();
  await page.reload();
  await media.locator('img[data-ready="true"]').waitFor();
  assert.equal(await selector.count(),0);
  await page.locator('.sidebar a[href="/settings"]').click();
  await page.waitForURL('**/settings');
  assert.equal(await settingsRadio('show').isChecked(),true,'reload resets preference');
  await settingsRadio('conceal_unrated').check();
  await page.getByRole('button',{name:'重設介面偏好',exact:true}).click();
  assert.equal(await settingsRadio('show').isChecked(),true,'reset includes content display');
  await page.goto(new URL('/pools/1',origin).href);
  await cards.nth(8).waitFor();
  await selector.selectOption('conceal_high');
  await cards.nth(0).getByTestId('concealed-media').waitFor();
  assert.equal(await cards.count(),9);
  assert.equal(await cards.locator('img').count(),5);
  await page.goto(new URL('/posts/demo/9',origin).href);
  await media.getByText('沒有可讀取的授權圖片',{exact:true}).waitFor();
  assert.equal(await media.locator('img').count(),0);
  assert.equal(await page.getByRole('link',{name:'開啟原圖'}).count(),0);
  assert.equal(mediaReads.some(p=>p.includes('/posts/9/media/')),false);
  // The unified detail reads lightweight asset/snapshot/processing status in
  // overview; evidence, region and comparison reads must still be lazy.
  assert.equal(analysisReads.some(p=>/\/(observations|regions|comparisons)$/.test(p)),false);
  assert.deepEqual(writes,[]);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);

  // Actual keyboard events, decoded image swaps and history restoration.
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.addInitScript(()=>{
    const trace=[];
    window.__brandTrace=trace;
    const capture=()=>{
      for(const node of document.querySelectorAll('.rating-thumbnail'))if(!node.dataset.fixtureObserved){
        node.dataset.fixtureObserved='true';trace.push({kind:'initial-grade',value:node.dataset.placeholderRating});
      }
      const overlay=document.querySelector('.route-loading-overlay');
      const brand=overlay?.querySelector('.branded-loading');
      if(overlay&&brand&&overlay.dataset.fixturePhase!==overlay.dataset.loadingPhase){
        overlay.dataset.fixturePhase=overlay.dataset.loadingPhase;
        trace.push({kind:'loader',value:brand.dataset.loadingVariant,phase:overlay.dataset.loadingPhase,at:performance.now(),animation:getComputedStyle(overlay).animationName});
      }
    };
    new MutationObserver(capture).observe(document,{childList:true,subtree:true,attributes:true,attributeFilter:['data-loading-phase']});
  });
  let resumePosts;
  holdPosts=new Promise(resolve=>{resumePosts=resolve;});
  await page.goto(new URL('/posts',origin).href,{waitUntil:'domcontentloaded'});
  const routeOverlay=page.locator('.viewer-route-frame:not([hidden]) .route-loading-overlay');
  await routeOverlay.waitFor();
  assert.equal(await routeOverlay.getAttribute('data-loading-phase'),'enter');
  await page.waitForTimeout(500);
  assert.equal(await routeOverlay.getAttribute('data-loading-phase'),'enter','real primary read keeps the same overlay beyond the floor');
  resumePosts();holdPosts=null;
  await cards.nth(8).waitFor();
  await routeOverlay.waitFor({state:'detached'});
  const pagePhases=await page.evaluate(()=>window.__brandTrace.filter(item=>item.kind==='loader'));
  assert.deepEqual(pagePhases.map(item=>[item.value,item.phase,item.animation]),[['relay','enter','loading-surface-in'],['relay','exit','loading-surface-out']]);
  assert.ok(pagePhases[1].at-pagePhases[0].at>=400);
  await page.waitForFunction(()=>document.querySelector('.post-card .rating-thumbnail')?.dataset.placeholderRating==='questionable'||document.querySelector('.post-card .rating-thumbnail')?.dataset.placeholderRating==='explicit');
  assert.ok(await page.evaluate(()=>window.__brandTrace.some(item=>item.kind==='loader'&&item.value==='relay')));
  assert.ok(await page.evaluate(()=>window.__brandTrace.filter(item=>item.kind==='initial-grade').length===9&&window.__brandTrace.filter(item=>item.kind==='initial-grade').every(item=>item.value==='unknown')));
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('.post-card img')).every(img=>img.complete&&img.naturalWidth>0&&getComputedStyle(img).opacity==='1'));
  await selector.selectOption('show');
  const imageReady=async id=>{
    await viewer.getByRole('heading',{name:'#'+id,exact:true}).waitFor();
    await page.waitForFunction(id=>{
      const image=document.querySelector('.viewer-stage-layer[data-pending="false"][data-outgoing="false"] img[data-ready="true"]');
      return image?.complete&&image.naturalWidth>0&&image.getAttribute('src')?.includes('/posts/'+id+'/')&&getComputedStyle(image).opacity==='1';
    },id);
  };
  // Directional focus is independent of opening a preview. Start from a
  // neutral page, then check the actual rendered row geometry.
  await page.evaluate(()=>document.activeElement?.blur());
  const beforeFocusBox=await cards.first().locator('.post-placeholder').boundingBox();
  const activeCard=()=>cards.evaluateAll(nodes=>nodes.indexOf(document.activeElement));
  await page.keyboard.press('ArrowRight');
  assert.equal(await activeCard(),0);
  const frameFocus=await cards.first().evaluate(node=>{
    const frame=node.querySelector('.post-placeholder');
    const ring=getComputedStyle(frame,'::after');
    return {focus:node.matches(':focus-visible'),background:getComputedStyle(node).backgroundColor,
      outline:getComputedStyle(node).outlineStyle,border:ring.borderTopColor,
      marker:getComputedStyle(node).getPropertyValue('--focus-marker').trim(),
      borderWidth:ring.borderTopWidth};
  });
  assert.equal(frameFocus.focus,true);
  assert.equal(frameFocus.background,'rgba(0, 0, 0, 0)');
  assert.equal(frameFocus.outline,'none');
  assert.equal(frameFocus.borderWidth,'2px');
  assert.notEqual(frameFocus.border,'rgba(0, 0, 0, 0)');
  const afterFocusBox=await cards.first().locator('.post-placeholder').boundingBox();
  assert.equal(afterFocusBox.width,beforeFocusBox.width);
  assert.equal(afterFocusBox.height,beforeFocusBox.height);
  await page.keyboard.press('ArrowRight');assert.equal(await activeCard(),1);
  await page.keyboard.press('ArrowLeft');assert.equal(await activeCard(),0);
  const downIndex=await cards.evaluateAll(nodes=>{
    const boxes=nodes.map(node=>node.getBoundingClientRect());
    const first=boxes[0];
    const nextTop=Math.min(...boxes.filter(box=>box.top>first.top+2).map(box=>box.top));
    const center=box=>box.left+box.width/2;
    return boxes.map((box,i)=>({box,i})).filter(({box})=>Math.abs(box.top-nextTop)<=2)
      .sort((a,b)=>Math.abs(center(a.box)-center(first))-Math.abs(center(b.box)-center(first)))[0]?.i??-1;
  });
  if(downIndex>=0){
    await page.keyboard.press('ArrowDown');assert.equal(await activeCard(),downIndex);
    await page.keyboard.press('ArrowUp');assert.equal(await activeCard(),0);
  }
  assert.equal(await viewer.count(),0,'focus movement never opens a preview');
  await page.keyboard.down('Enter');
  await imageReady(1);
  // Simulate key repeat after the viewer is fully ready; a fresh press is
  // required to enter the detail route.
  await page.keyboard.down('Enter');
  assert.equal(new URL(page.url()).pathname,'/posts');
  await page.keyboard.up('Enter');
  assert.equal(await viewer.locator('.viewer-source-group').evaluate(group=>{
    const icon=group.querySelector('.processing-indicator'),label=group.querySelector('.viewer-source');
    return !!icon&&!!label&&icon.getBoundingClientRect().right<=label.getBoundingClientRect().left;
  }),true,'Processing icon precedes the source label');
  const before=mediaReads.length;
  const displayed=viewer.locator('.viewer-stage-layer[data-pending="false"][data-outgoing="false"] img[data-ready="true"]');
  const previousImage=await displayed.elementHandle();
  const previousViewport=viewer.locator('.viewer-stage-layer[data-pending="false"][data-outgoing="false"] .floating-image-viewport');
  await viewer.getByRole('button',{name:'放大圖片',exact:true}).click();
  const previousZoom=await previousViewport.getAttribute('data-zoom');
  assert.ok(Number(previousZoom)>1);
  await viewer.locator('.floating-image-toolbar').focus();
  let resumeSample;
  holdSample=new Promise(resolve=>{resumeSample=resolve;});
  await page.evaluate(()=>{
    for(let i=0;i<3;i++)document.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
  });
  await viewer.locator('.viewer-stage-layer[data-pending="true"] img').waitFor({state:'attached'});
  await viewer.locator('.viewer-info-stage[data-info-pending="true"]').waitFor({state:'attached'});
  assert.equal(await viewer.locator('.viewer-info-stage[data-info-pending="false"] h2').textContent(),'#1','old information stays visible while new media is prepared');
  assert.equal(await viewer.locator('.viewer-info-stage[data-info-pending="true"]').evaluate(el=>el.inert),true);
  const details=viewer.locator('.floating-image-details');
  assert.equal(await details.evaluate(el=>getComputedStyle(el).scrollbarGutter),'stable');
  assert.ok(await previousImage.evaluate(el=>el.isConnected&&getComputedStyle(el).visibility==='visible'));
  assert.equal(await previousImage.evaluate(el=>el.closest('.floating-image-viewport').dataset.zoom),previousZoom,'previous image never resets before the candidate decodes');
  assert.equal(await viewer.locator('.floating-image-layout').evaluate(el=>getComputedStyle(el).opacity),'1');
  await viewer.locator('.viewer-switch-status').waitFor();
  assert.equal(await viewer.locator('.viewer-loading-overlay .branded-loader').getAttribute('data-loading-variant'),'focus');
  // Observe the bounded fade before releasing the delayed image response;
  // a later Playwright poll need not catch the short-lived outgoing node.
  const slot=viewer.locator('.viewer-media-slot');
  await slot.evaluate(el=>{
    const observer=new MutationObserver(()=>{
      const old=el.querySelector('.viewer-stage-layer[data-outgoing="true"]');
      if(!old)return;
      el.dataset.swapAnimation=getComputedStyle(old).animationName;
      el.dataset.loaderExit=el.querySelector('.viewer-loading-overlay')?.dataset.loadingPhase??'missing';
      el.dataset.swapInert=String(old.inert);
      el.dataset.swapZoom=old.querySelector('.floating-image-viewport').dataset.zoom;
      el.dataset.swapLayoutOpacity=getComputedStyle(el.closest('.floating-image-layout')).opacity;
      observer.disconnect();
    });
    observer.observe(el,{attributes:true,childList:true,subtree:true});
  });
  resumeSample();holdSample=null;
  await imageReady(4);
  assert.equal(await viewer.locator('.viewer-info-stage[data-info-pending="false"] h2').textContent(),'#4','image and information commit together');
  assert.equal(await viewer.locator('.viewer-info-stage[data-info-pending="true"]').count(),0);
  assert.equal(await slot.getAttribute('data-swap-animation'),'viewer-image-swap');
  assert.equal(await slot.getAttribute('data-loader-exit'),'exit');
  assert.equal(await slot.getAttribute('data-swap-inert'),'true');
  assert.equal(await slot.getAttribute('data-swap-zoom'),previousZoom,'outgoing layer keeps its own zoom');
  assert.equal(await previousViewport.getAttribute('data-zoom'),'1','incoming image starts at Fit');
  assert.equal(await slot.getAttribute('data-swap-layout-opacity'),'1');
  await viewer.locator('.viewer-stage-layer[data-outgoing="true"]').waitFor({state:'detached'});
  assert.equal(await viewer.locator('.viewer-stage-layer').count(),1);
  assert.equal(mediaReads.slice(before).some(p=>/\/posts\/[23]\/media\/sample$/.test(p)),false,'skipped candidates must not request full samples');
  await viewer.getByRole('button',{name:'上一張',exact:true}).click();
  await imageReady(3);
  // Rapid navigation cancels an outgoing layer instead of queuing another fade.
  await page.evaluate(()=>document.activeElement?.blur());
  await page.keyboard.press('ArrowRight');
  await imageReady(4);
  await viewer.locator('.viewer-stage-layer[data-outgoing="true"]').waitFor({state:'detached'});
  assert.equal(await viewer.locator('.viewer-stage-layer[data-pending="false"][data-outgoing="false"] img[data-ready="true"]').evaluate(el=>el.getAnimations().every(a=>a.effect?.getKeyframes().every(f=>!('transform' in f)))),true);
  await page.keyboard.press('Enter');
  await page.waitForURL('**/posts/demo/4');
  await page.getByRole('button',{name:'返回圖片瀏覽器'}).waitFor();
  await page.goBack();
  await imageReady(4);
  assert.match(await viewer.locator('.viewer-position').innerText(),/4\s*\/\s*9/);
  await viewer.getByRole('link',{name:'完整圖片資訊'}).click();
  await page.getByRole('button',{name:'返回圖片瀏覽器'}).click();
  await imageReady(4);
  await viewer.getByRole('button',{name:'關閉',exact:true}).click();
  await viewer.waitFor({state:'hidden'});
  assert.equal(await cards.first().evaluate(node=>document.activeElement===node),true);

  // Space owns the presentation surface, without guarding detail activation.
  await cards.first().click();
  await imageReady(1);
  const layout=viewer.locator('.floating-image-layout');
  const clip=viewer.locator('.viewer-info-clip');
  const activeLayer=viewer.locator('.viewer-stage-layer[data-pending="false"][data-outgoing="false"]');
  const activeViewport=activeLayer.locator('.floating-image-viewport');
  const zoomIn=activeLayer.getByRole('button',{name:'放大圖片',exact:true});
  const fit=activeLayer.getByRole('button',{name:'適應視窗',exact:true});
  const waitPanel=()=>page.waitForFunction(()=>document.querySelector('.floating-image-layout')?.getAttribute('data-panel-moving')==='false');
  const mediaReady=async id=>page.waitForFunction(id=>{
    const image=document.querySelector('.viewer-stage-layer[data-pending="false"][data-outgoing="false"] img[data-ready="true"]');
    return image?.complete&&image.naturalWidth>0&&image.getAttribute('src')?.includes('/posts/'+id+'/');
  },id);
  const splitWidth=(await activeViewport.boundingBox()).width;
  const zoomGroup=activeLayer.locator('.media-zoom-group');
  const zoomLeft=(await zoomGroup.boundingBox()).x;
  assert.equal(await activeLayer.locator('.floating-image-zoom').evaluate(el=>getComputedStyle(el).justifyContent),'flex-start');
  await viewer.evaluate(el=>el.focus());
  assert.equal(await viewer.evaluate(el=>getComputedStyle(el).outlineStyle),'none','neutral modal has no focus frame');
  await viewer.locator('.floating-image-toolbar').focus();
  assert.equal(await viewer.locator('.floating-image-toolbar').evaluate(el=>getComputedStyle(el).outlineStyle),'none');
  await zoomIn.click();
  assert.ok(Math.abs((await zoomGroup.boundingBox()).x-zoomLeft)<1);
  assert.ok(Number(await activeViewport.getAttribute('data-zoom'))>1);
  // Inspect and pause the actual animation synchronously; do not rely on
  // catching a 220ms transition via separate browser round trips.
  const reset=await fit.evaluate(button=>{
    const img=button.closest('.floating-image-stage').querySelector('img[data-ready="true"]');
    button.click();
    const animation=img.getAnimations().find(item=>item.effect?.getKeyframes?.().some(frame=>String(frame.transform).includes('scale(1)')));
    if(!animation)return null;
    const timing=animation.effect.getTiming();
    animation.pause();
    animation.currentTime=Number(timing.delay)+Number(timing.duration)/2;
    return {delay:timing.delay,duration:timing.duration};
  });
  assert.deepEqual(reset,{delay:20,duration:220});
  assert.equal(Number(await activeViewport.getAttribute('data-zoom')),1,'Fit target commits immediately');
  // Wheel interrupts from the rendered transform instead of restarting at
  // Fit or waiting for the old animation to finish.
  await activeViewport.evaluate(el=>{
    const rect=el.getBoundingClientRect();
    el.dispatchEvent(new WheelEvent('wheel',{deltaY:-80,clientX:rect.left+rect.width*.65,clientY:rect.top+rect.height*.5,bubbles:true,cancelable:true}));
  });
  assert.ok(Number(await activeViewport.getAttribute('data-zoom'))>1);
  assert.equal(await activeViewport.locator('img').evaluate(img=>img.getAnimations().length),0);
  await fit.click();
  await activeViewport.locator('img').evaluate(async img=>{await Promise.allSettled(img.getAnimations().map(animation=>animation.finished));});
  assert.equal(Number(await activeViewport.getAttribute('data-zoom')),1);
  // Zoom and pan in image coordinates rather than viewport pixels.
  for(let i=0;i<7;i++)if(await zoomIn.isEnabled())await zoomIn.click();
  assert.equal(Number(await activeViewport.getAttribute('data-zoom')),4);
  const panBox=await activeViewport.boundingBox();
  await page.mouse.move(panBox.x+panBox.width/2,panBox.y+panBox.height/2);
  await page.mouse.down();await page.mouse.move(panBox.x+panBox.width/2+70,panBox.y+panBox.height/2+40,{steps:4});await page.mouse.up();
  const viewerCenter=()=>activeViewport.evaluate(el=>{
    const img=el.querySelector('img'),css=getComputedStyle(el);
    const w=el.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight);
    const h=el.clientHeight-parseFloat(css.paddingTop)-parseFloat(css.paddingBottom);
    const scale=Math.min(w/img.naturalWidth,h/img.naturalHeight);
    const m=new DOMMatrixReadOnly(getComputedStyle(img).transform),zoom=Math.hypot(m.a,m.b);
    return {zoom,x:.5-m.e/(img.naturalWidth*scale*zoom),y:.5-m.f/(img.naturalHeight*scale*zoom)};
  });
  const anchor=await viewerCenter();
  assert.ok(Math.abs(anchor.x-.5)>.005);
  const assertCenter=async()=>{
    const current=await viewerCenter();
    assert.equal(current.zoom,anchor.zoom);
    assert.ok(Math.abs(current.x-anchor.x)<.005&&Math.abs(current.y-anchor.y)<.005,'pane preserves the image-space center');
  };
  for(const target of ['false','true','false']){
    const trace=await layout.evaluate(async el=>{
      const bar=el.closest('dialog').querySelector('.floating-image-toolbar');
      const viewport=el.querySelector('.viewer-stage-layer[data-pending="false"][data-outgoing="false"] .floating-image-viewport');
      bar.focus();
      for(const key of [' ','ArrowRight','ArrowLeft',' '])bar.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
      await new Promise(resolve=>requestAnimationFrame(resolve));
      return {visible:el.querySelector('.viewer-info-clip').dataset.panelVisible,
        moving:el.dataset.panelMoving,busy:el.dataset.panelBusy,zoom:Number(viewport.dataset.zoom),
        nextDisabled:bar.querySelector('button[aria-label="下一張"]').disabled,
        effects:viewport.querySelector('img').getAnimations().length};
    });
    assert.equal(trace.visible,target);assert.equal(trace.zoom,4);
    assert.equal(trace.moving,'true');assert.equal(trace.busy,'true');assert.equal(trace.nextDisabled,true);
    assert.equal(trace.effects,0,'pane layout does not start a Fit animation');
    await waitPanel();await assertCenter();
    assert.match(await viewer.locator('.viewer-position').innerText(),/1\s*\/\s*9/);
  }
  assert.ok((await activeViewport.boundingBox()).width>splitWidth);
  assert.ok(Math.abs((await zoomGroup.boundingBox()).x-zoomLeft)<1,'zoom remains left anchored after panel toggle');
  await page.keyboard.press('ArrowRight');
  await mediaReady(2);
  assert.equal(Number(await activeViewport.getAttribute('data-zoom')),1,'new image starts at Fit');
  await zoomIn.click();
  await page.keyboard.press('ArrowLeft');
  await mediaReady(1);
  assert.equal(Number(await activeViewport.getAttribute('data-zoom')),1,'previous image zoom is not remembered');
  await page.keyboard.press('ArrowRight');
  await mediaReady(2);
  await zoomIn.click();
  await page.keyboard.press('Space');
  await waitPanel();
  assert.equal(await clip.getAttribute('data-panel-visible'),'true');
  assert.ok(Number(await activeViewport.getAttribute('data-zoom'))>1,'showing the pane retains zoom');
  // Enter must remain available during the single layout guard.
  await layout.evaluate(el=>{
    const observer=new MutationObserver(()=>{
      if(el.getAttribute('data-panel-moving')!=='true')return;
      const bar=el.closest('dialog').querySelector('.floating-image-toolbar');
      const next=bar.querySelector('button[aria-label="下一張"]');
      if(!next.disabled)throw new Error('pane guard must cover navigation');
      observer.disconnect();
      bar.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
    });
    observer.observe(el,{attributes:true,attributeFilter:['data-panel-moving']});
  });
  await page.keyboard.press('Space');
  await page.waitForURL('**/posts/demo/2');
  await page.getByRole('button',{name:'返回圖片瀏覽器'}).click();
  await mediaReady(2);
  assert.equal(await clip.getAttribute('data-panel-visible'),'false','panel preference survives detail return');
  assert.equal(Number(await activeViewport.getAttribute('data-zoom')),1,'return starts at Fit');
  await viewer.getByRole('button',{name:'關閉',exact:true}).click();
  await viewer.waitFor({state:'hidden'});

  await page.emulateMedia({reducedMotion:'reduce'});
  await cards.first().click();
  await imageReady(1);
  await zoomIn.click();
  await fit.click();
  assert.equal(Number(await activeViewport.getAttribute('data-zoom')),1);
  assert.equal(await activeViewport.locator('img').evaluate(img=>img.getAnimations().length),0,'reduced motion skips Fit animation');
  await zoomIn.click();
  const reducedZoom=await activeViewport.getAttribute('data-zoom');
  await page.keyboard.press('Space');
  assert.equal(await activeViewport.getAttribute('data-zoom'),reducedZoom,'reduced motion retains zoom too');
  assert.equal(await layout.getAttribute('data-panel-moving'),'false','reduced motion skips the panel guard');
  assert.equal(await clip.getAttribute('data-panel-visible'),'false');
  await page.keyboard.press('ArrowRight');
  await mediaReady(2);
  assert.equal(await viewer.locator('.viewer-stage-layer[data-outgoing="true"]').count(),0,'reduced motion skips crossfade');
  await viewer.getByRole('button',{name:'關閉',exact:true}).click();
  await viewer.waitFor({state:'hidden'});
  assert.deepEqual(writes,[]);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('Viewer fixture: decoded swaps, coalesced navigation, keyboard, full detail and history restoration.');
} finally { await browser.close(); }
