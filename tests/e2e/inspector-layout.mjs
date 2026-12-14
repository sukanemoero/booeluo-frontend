// Isolated browser-layout regression; no server, React, images or AI calls.
// Run: corepack yarn node tests/e2e/inspector-layout.mjs
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const css=await readFile(new URL('../../src/shared/ui/image-inspector.css',import.meta.url),'utf8');
const scrollbarCss=await readFile(new URL('../../src/scrollbar.css',import.meta.url),'utf8');
const facets=(count,tags)=>'<div class="inspector-stack"><ul class="inspector-facets">'+Array.from({length:count},(_,i)=>'<li><div class="inspector-heading"><strong>Dimension '+i+'</strong><span>present</span></div><ul class="inspector-chips">'+Array.from({length:tags},(_,j)=>'<li class="inspector-chip">long multi word tag '+j+'</li>').join('')+'</ul></li>').join('')+'</ul></div>';
const subjects=n=>'<section class="inspector-stack"><p>Subjects</p><div class="inspector-subject-map">'+Array.from({length:n},(_,i)=>'<div class="inspector-subject-box" style="left:'+i+'%;top:'+i+'%;width:50%;height:50%"><span>s'+(i+1)+'</span></div>').join('')+'</div>'+Array.from({length:n},(_,i)=>'<section class="image-result-group inspector-stack"><div class="inspector-heading"><h4>s'+(i+1)+' · character</h4><span>located</span></div>'+facets(5,4)+'<div><button type="button">Position</button><div hidden>coordinates</div></div></section>').join('')+'</section>';
const markup=n=>'<div class="inspector-stack" data-testid="analysis-inspector"><div class="inspector-stack"><section class="inspector-classification inspector-stack"><h3>Structure and subjects</h3><h4>Whole image</h4>'+facets(13,6)+'<section class="image-result-group inspector-stack"><h4>Individual subjects</h4>'+subjects(n)+'</section></section></div></div>';

// A hung renderer can prevent CDP replies and even browser.close(). The
// independent watchdog makes the regression fail instead of hanging CI.
const watchdog=setTimeout(()=>{console.error('Image inspector layout watchdog expired');process.exit(1);},45000);
const browser=await chromium.launch({headless:true,args:['--disable-gpu'],...(process.env.BOOELUO_BROWSER_EXECUTABLE?{executablePath:process.env.BOOELUO_BROWSER_EXECUTABLE}:{})});
try {
  const page=await browser.newPage();
  page.setDefaultTimeout(5000);
  for(const width of [320,768,1440]){
    await page.setViewportSize({width,height:900});
    for(const n of [1,8]){
      await page.setContent('<!doctype html><style>*{box-sizing:border-box}body{margin:0;font:14px Arial}'+css+'</style><div class="image-workspace"><div class="image-detail-layout"><div class="image-media">Image</div><div class="image-splitter"></div><div class="image-inspector-slot"><section class="image-inspector inspector-stack"><header class="image-inspector-fixed"><nav class="inspector-tabs"><button id="tab" type="button">Structure</button><button id="overview" type="button">Overview</button></nav></header><div class="image-inspector-scroll"><div class="inspector-stack image-detail-content" id="content">Overview</div></div></section></div></div></div>');
      await page.evaluate(html=>{
        const content=document.getElementById('content');
        document.getElementById('tab').onclick=()=>{
          const start=performance.now();
          content.innerHTML=html;
          // Force the same layout work that blocks the next input event.
          void document.body.offsetHeight;
          content.dataset.layoutMs=String(performance.now()-start);
        };
        document.getElementById('overview').onclick=()=>{content.textContent='Overview';};
      },markup(n));
      for(let pass=0;pass<2;pass++){
        await page.locator('#tab').click();
        const content=page.locator('#content');
        const ms=Number(await content.getAttribute('data-layout-ms'));
        assert.ok(Number.isFinite(ms)&&ms<5000,'Pathological layout: '+ms+'ms, width='+width+', subjects='+n);
        assert.equal(await content.locator('.inspector-subject-box').count(),n);
        assert.equal(await content.locator('.inspector-facets > li').count(),13+n*5);
        const map=await content.locator('.inspector-subject-map').boundingBox();
        assert.ok(map&&map.width>0&&map.width<=300&&Math.abs(map.width-map.height)<2,'Position map remains square');
        await page.locator('#overview').click();
        assert.equal(await content.textContent(),'Overview');
        console.log('width='+width+' subjects='+n+' layout='+ms.toFixed(1)+'ms; next click passed');
      }
    }
  }
  // Both inspectors share this native scrollbar skin. Check the computed
  // color/alpha contract independently of image and API fixtures.
  await page.setViewportSize({width:800,height:600});
  await page.emulateMedia({reducedMotion:'no-preference',forcedColors:'none'});
  await page.setContent('<!doctype html><style>:root{--muted:#9aa89e;--motion-scrollbar-enter:120ms;--motion-scrollbar-exit:180ms;--motion-easing-ease-out:ease-out;color-scheme:dark}body{margin:0;background:#171b18}.scroll-fixture{width:240px;height:200px;overflow:auto;background:#1e2420}'+scrollbarCss+'</style><div class="scroll-fixture image-inspector-scroll auto-scrollbar" tabindex="0"><div style="height:1000px">Detail</div></div><aside class="scroll-fixture floating-image-details auto-scrollbar"><div style="height:1000px">Viewer</div></aside>');
  const alpha=el=>el.evaluate(node=>getComputedStyle(node).getPropertyValue('--auto-scrollbar-visibility').trim());
  const waitAlpha=(selector,value)=>page.waitForFunction(({selector,value})=>getComputedStyle(document.querySelector(selector)).getPropertyValue('--auto-scrollbar-visibility').trim()===value,{selector,value});
  for(const selector of ['.image-inspector-scroll','.floating-image-details']){
    const scroller=page.locator(selector);
    await page.mouse.move(700,500);
    await waitAlpha(selector,'0%');
    const geometry=await scroller.evaluate(el=>({width:el.clientWidth,gutter:getComputedStyle(el).scrollbarGutter,transition:getComputedStyle(el).transitionProperty}));
    assert.equal(geometry.gutter,'stable');
    assert.equal(geometry.transition,'--auto-scrollbar-visibility','animate alpha instead of the native color');
    await scroller.hover({position:{x:30,y:30}});
    await waitAlpha(selector,'45%');
    await scroller.evaluate(el=>{el.setAttribute('data-scroll-active','');el.scrollTop=25;});
    await waitAlpha(selector,'100%');
    assert.equal(await scroller.evaluate(el=>el.scrollTop),25);
    assert.equal(await scroller.evaluate(el=>getComputedStyle(el,'::-webkit-scrollbar-thumb').backgroundColor),'rgb(154, 168, 158)');
    await page.mouse.move(700,500);
    await scroller.evaluate(el=>el.removeAttribute('data-scroll-active'));
    await waitAlpha(selector,'0%');
    assert.equal(await scroller.evaluate(el=>el.clientWidth),geometry.width,'visibility does not resize the content');
    await page.emulateMedia({reducedMotion:'reduce'});
    await scroller.evaluate(el=>el.setAttribute('data-scroll-thumb',''));
    assert.equal(await alpha(scroller),'100%');
    await scroller.evaluate(el=>el.removeAttribute('data-scroll-thumb'));
    assert.equal(await alpha(scroller),'0%');
    await page.emulateMedia({reducedMotion:'no-preference'});
  }
  await page.emulateMedia({forcedColors:'active'});
  for(const selector of ['.image-inspector-scroll','.floating-image-details']){
    assert.equal(await page.locator(selector).evaluate(el=>getComputedStyle(el).scrollbarColor),'auto','retain system high-contrast scrollbar');
  }
  console.log('Native scrollbar visibility, geometry and palette contracts passed');
} finally {await browser.close();clearTimeout(watchdog);}
