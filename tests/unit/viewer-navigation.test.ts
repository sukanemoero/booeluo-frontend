import test from 'node:test';
import assert from 'node:assert/strict';
import { createOpeningTransition } from '../../src/features/image-viewer/interaction.ts';
import { adjacentViewerEntry, extendViewerPage, viewerConcealed, type ViewerEntry } from '../../src/features/image-viewer/index.ts';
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

test('thumbnail opening transition is consumed or discarded for the entire viewer session',()=>{
  const origin={x:1,y:2,width:3,height:4} as DOMRect;
  const session=createOpeningTransition(origin);
  assert.equal(session.take(),origin);
  assert.equal(session.take(),null,'returning to the first image cannot replay opening');
  const skipped=createOpeningTransition(origin);
  skipped.discard();
  assert.equal(skipped.take(),null,'navigating before the initial load skips the entrance');
  assert.equal(createOpeningTransition(origin).take(),origin,'reopening starts a new session');
  assert.equal(createOpeningTransition(null).take(),null);
});
