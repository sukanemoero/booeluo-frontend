import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { noticeTiming, disclosureGuardMs, motionCssTokens, motionEnabled, motionFlags, motionPolicy, motionTiming, uploadRowGuardMs, workspaceGuardMs, revealWaitMs, minimumLoadingWaitMs, loadingPresencePhase, galleryStaggerWaitMs, galleryAppearance, type MotionEffect } from '../../src/core/motion.ts';

const effects=Object.keys(motionFlags.effects) as MotionEffect[];

test('every motion effect has a policy and timing; defaults are enabled',()=>{
  assert.equal(motionFlags.enabled,true);
  for(const effect of effects){
    assert.equal(motionEnabled(effect),true,effect);
    assert.ok(effect in motionTiming,effect);
    assert.ok(effect in motionPolicy,effect);
  }
  assert.equal(motionPolicy.disclosure,'guarded');
  assert.equal(motionPolicy.uploadRow,'guarded');
  assert.equal(motionPolicy.workspace,'guarded');
  for(const effect of ['tabs','page','list','viewer','inspectorTab','annotation'] as const)assert.equal(motionPolicy[effect],'visual');
});

test('global off resolves every CSS time to zero and stops looping effects',()=>{
  const flags={...motionFlags,enabled:false};
  for(const effect of effects)assert.equal(motionEnabled(effect,flags),false);
  const css=motionCssTokens(flags);
  for(const [key,value] of Object.entries(css)){
    if(value.endsWith('ms'))assert.equal(value,'0ms',key);
  }
  assert.equal(css['--motion-loading-name'],'none');
  assert.equal(css['--motion-upload-progress-name'],'none');
});

test('one effect can be turned off independently',()=>{
  const flags={...motionFlags,effects:{...motionFlags.effects,disclosure:false}};
  const css=motionCssTokens(flags);
  assert.equal(motionEnabled('disclosure',flags),false);
  assert.equal(css['--motion-disclosure-open'],'0ms');
  assert.equal(css['--motion-disclosure-reveal-delay'],'0ms');
  assert.equal(motionEnabled('tabs',flags),true);
  assert.equal(css['--motion-tabs-duration'],motionTiming.tabs.duration+'ms');
});

test('visual input guards outlast all their related animations',()=>{
  const d=motionTiming.disclosure,r=motionTiming.uploadRow;
  assert.ok(disclosureGuardMs()>=Math.max(d.open+d.delay,d.close+d.delay,d.reveal+d.revealDelay,d.cooldown));
  assert.ok(uploadRowGuardMs()>=Math.max(r.open+r.delay,r.close+r.delay,r.reveal+r.revealDelay,r.cooldown));
});

test('CSS motion token references resolve from the single source',()=>{
  const css=motionCssTokens();
  const root=fileURLToPath(new URL('../../src/',import.meta.url));
  function walk(directory:string){
    for(const entry of readdirSync(directory,{withFileTypes:true})){
      const path=join(directory,entry.name);
      if(entry.isDirectory())walk(path);
      else if(entry.name.endsWith('.css')){
        const source=readFileSync(path,'utf8');
        const rules=source.replace(/\/\*[\s\S]*?\*\//g,'');
        for(const [,value] of rules.matchAll(/(?:^|[;{\s])(?:animation|transition)(?:-[\w-]+)?\s*:\s*([^;}]+)/gi)){
          const local=value!.replace(/var\(--motion-[\w-]+\)/g,'');
          assert.doesNotMatch(local,/(?:\d|\.)+(?:ms|s)\b|cubic-bezier\(|\b(?:linear|ease(?:-in-out|-in|-out)?)\b/i,path+': '+value);
        }
        for(const match of source.matchAll(/var\((--motion-[\w-]+)/g)){
          assert.ok(Object.hasOwn(css,match[1]!),path+': '+match[1]);
        }
      }
    }
  }
  walk(root);
});

test('skeleton motion and message reading time are independent of other effects',()=>{
  const disabled=motionCssTokens({...motionFlags,effects:{...motionFlags.effects,loading:false}});
  assert.equal(disabled['--motion-loading-skeleton'],'0ms');
  assert.equal(disabled['--motion-tabs-duration'],motionTiming.tabs.duration+'ms');
  assert.equal(motionCssTokens()['--motion-loading-skeleton'],motionTiming.loading.skeleton+'ms');
  assert.ok(noticeTiming.toast>motionTiming.list.duration);
});

test('workspace guard covers both grid and panel transitions',()=>{
  const w=motionTiming.workspace;
  assert.ok(workspaceGuardMs()>=Math.max(w.cooldown,w.delay+w.duration,w.delay+w.panel));
});
test('coordinated reveal never extends the primary-ready deadline',()=>{
  const t=motionTiming.reveal;
  assert.equal(revealWaitMs(0,false),t.settle);
  assert.equal(revealWaitMs(0,true),t.maxWait);
  assert.equal(revealWaitMs(t.maxWait-10,true),10);
  assert.equal(revealWaitMs(t.maxWait-10,false),10);
  assert.equal(revealWaitMs(t.maxWait+1,true),0);
});

test('workspace motion is a single layout guard, without Fit preparation timing',()=>{
  assert.equal(Object.hasOwn(motionTiming.workspace,'fitOverlap'),false);
  assert.equal(Object.hasOwn(motionCssTokens(),'--motion-workspace-fit-overlap'),false);
  assert.equal(workspaceGuardMs(),320);
});

test('minimum loading overlaps the real read and never adds a full floor afterwards',()=>{
  const min=motionTiming.page.minLoading;
  assert.equal(min,150);assert.equal(motionTiming.viewer.minLoading,min);
  assert.equal(minimumLoadingWaitMs(0,min),150);
  assert.equal(minimumLoadingWaitMs(50,min),100);
  assert.equal(minimumLoadingWaitMs(200,min),0);
  assert.equal(minimumLoadingWaitMs(-1,min),min);
});
test('gallery reveal uses bounded ready-time slots, never blocks a later ready source',()=>{
  const now=1000;
  let last:number|null=null;
  const waits=Array.from({length:100},()=>{const wait=galleryStaggerWaitMs(now,last);last=now+wait;return wait;});
  assert.deepEqual(waits.slice(0,5),[50,110,170,230,240]);
  assert.ok(waits.every(wait=>wait<=motionTiming.gallery.maxStagger));
  assert.equal(galleryStaggerWaitMs(2000,last),50);
  assert.equal(galleryAppearance.ratingOpacity,.1);
  const css=motionCssTokens({...motionFlags,enabled:false});
  assert.equal(css['--gallery-image-inset'],'5px');
  assert.equal(css['--gallery-rating-opacity'],'0.1');
  assert.equal(css['--motion-gallery-placeholder-delay'],'0ms');
  assert.equal(css['--motion-page-min-loading'],'0ms');
});

test('loader entry/exit shares global timing and exit is decorative only',()=>{
  const t=motionTiming.loading;
  assert.equal(t.fadeIn,70);assert.equal(t.fadeOut,100);
  assert.ok(t.fadeIn<motionTiming.page.minLoading);
  assert.ok(motionTiming.page.minLoading+t.fadeOut<1000);
  assert.equal(loadingPresencePhase(true,false,true),'enter');
  assert.equal(loadingPresencePhase(true,true,false),'enter');
  assert.equal(loadingPresencePhase(false,true,true),'exit');
  assert.equal(loadingPresencePhase(false,false,true),'hidden');
  assert.equal(loadingPresencePhase(false,true,false),'hidden');
  const css=motionCssTokens({...motionFlags,effects:{...motionFlags.effects,loading:false}});
  assert.equal(css['--motion-loading-fade-in'],'0ms');
  assert.equal(css['--motion-loading-fade-out'],'0ms');
});
