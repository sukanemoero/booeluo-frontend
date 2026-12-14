import test from 'node:test';
import assert from 'node:assert/strict';
import { scheduleViewerSelection, viewerMotion } from '../../src/features/image-viewer/interaction.ts';
import { adjacentViewerEntry, extendViewerPage, viewerConcealed, viewerMediaPaths, type ViewerEntry } from '../../src/features/image-viewer/index.ts';
const entry=(key:string):ViewerEntry=>({key,title:key,href:'/posts',read:async()=>{throw new Error('navigation must not invoke reads');}});
test('candidate identity preserves rank and bounded adjacent pages deduplicate overlap',()=>{
  const first={items:[entry('candidate-a'),entry('candidate-b')],previous:'1',next:'3'};
  const left=extendViewerPage(first,{items:[entry('candidate-z'),entry('candidate-a')],previous:null,next:'2'},-1);
  const right=extendViewerPage(left,{items:[entry('candidate-b'),entry('candidate-c')],previous:'2',next:null},1);
  assert.deepEqual(right.items.map(i=>i.key),['candidate-z','candidate-a','candidate-b','candidate-c']);
  assert.equal(adjacentViewerEntry(right.items,'candidate-a',-1)?.key,'candidate-z');
  assert.equal(adjacentViewerEntry(right.items,'candidate-b',1)?.key,'candidate-c');
  assert.equal(adjacentViewerEntry(right.items,'missing',1),null);
  assert.equal(right.previous,null);assert.equal(right.next,null);
});
test('concealment applies before authorized adjacent preload, unknown search ratings fail closed',()=>{
  const high={rating:{rating:'explicit' as const,analysisState:'succeeded' as const,detailState:'skipped' as const,schemaVersion:1 as const}};
  assert.equal(viewerConcealed(high,'show'),false);
  assert.equal(viewerConcealed(high,'conceal_high'),true);
  assert.equal(viewerConcealed({rating:null,requireRating:true},'conceal_high'),true);
  assert.equal(viewerConcealed({rating:null},'conceal_unrated'),true);
  assert.equal(viewerConcealed({rating:null},'conceal_high'),false);
});

test('rapid navigation commits only the last selected image',async()=>{
  const committed:string[]=[];
  const first=scheduleViewerSelection('a',v=>committed.push(v),10);
  first();
  const second=scheduleViewerSelection('b',v=>committed.push(v),10);
  second();
  scheduleViewerSelection('c',v=>committed.push(v),10);
  await new Promise<void>(resolve=>setTimeout(resolve,30));
  assert.deepEqual(committed,['c']);
  assert.ok(viewerMotion.settle>=viewerMotion.fadeOut);
});
test('closing invalidates pending selection',async()=>{
  const committed:string[]=[];
  scheduleViewerSelection('a',v=>committed.push(v),0)();
  await new Promise<void>(resolve=>setTimeout(resolve,10));
  assert.deepEqual(committed,[]);
});

test('selected viewer ranks only advertised media, including original-only assets',()=>{
  assert.deepEqual(viewerMediaPaths({original:'/original',sample:'/sample',preview:'/preview'}),['/original','/sample','/preview']);
  assert.deepEqual(viewerMediaPaths({original:'/original',sample:null,preview:null}),['/original']);
  assert.deepEqual(viewerMediaPaths({sample:'/same',preview:'/same'}),['/same']);
  assert.deepEqual(viewerMediaPaths({sample:null,preview:null}),[]);
});
