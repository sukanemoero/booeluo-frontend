// Isolated browser-layout regression; no server, React, images or AI calls.
// Run: corepack yarn node tests/e2e/inspector-layout.mjs
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const css=await readFile(new URL('../../src/shared/ui/image-inspector.css',import.meta.url),'utf8');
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
} finally {await browser.close();clearTimeout(watchdog);}
