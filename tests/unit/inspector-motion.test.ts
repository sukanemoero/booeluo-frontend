import test from 'node:test';
import assert from 'node:assert/strict';
import { adjacentInspectorTab,cropPreviewFlip,inspectorMotion,inspectorSlideOffset } from '../../src/core/inspector-motion.ts';

test('detail navigation follows visible tabs without wrapping or capturing unrelated keys',()=>{
  const tabs=['overview','subjects','related','evidence'] as const;
  assert.equal(adjacentInspectorTab(tabs,'subjects','ArrowRight'),'related');
  assert.equal(adjacentInspectorTab(tabs,'related','ArrowLeft'),'subjects');
  assert.equal(adjacentInspectorTab(tabs,'overview','ArrowLeft'),'overview');
  assert.equal(adjacentInspectorTab(tabs,'evidence','ArrowRight'),'evidence');
  assert.equal(adjacentInspectorTab(tabs,'related','Home'),'overview');
  assert.equal(adjacentInspectorTab(tabs,'subjects','End'),'evidence');
  assert.equal(adjacentInspectorTab(tabs,'unknown','ArrowRight'),null);
  assert.equal(adjacentInspectorTab(tabs,'subjects','ArrowUp'),null);
});
test('tab slide direction matches order and has a cancellable visual-only delay',()=>{
  const tabs=['overview','structure','subjects','related'];
  assert.equal(inspectorMotion.tabDelay,150);
  assert.equal(inspectorMotion.tabDuration,180);
  assert.equal(inspectorSlideOffset(tabs,'overview','related'),8);
  assert.equal(inspectorSlideOffset(tabs,'related','subjects'),-8);
  assert.equal(inspectorSlideOffset(tabs,'overview','overview'),0);
  assert.equal(inspectorSlideOffset(tabs,'missing','overview'),0);
});
test('crop zoom uses a uniform finite transform, not a layout animation',()=>{
  const small={x:10,y:20,width:100,height:100};
  const large={x:10,y:20,width:400,height:300};
  assert.deepEqual(cropPreviewFlip(small,large),{x:-150,y:-100,scale:.25});
  assert.deepEqual(cropPreviewFlip(large,small),{x:150,y:100,scale:3});
  assert.deepEqual(cropPreviewFlip({x:35,y:45,width:200,height:150},large),{x:-75,y:-50,scale:.5});
  assert.equal(cropPreviewFlip(small,small),null);
  assert.equal(cropPreviewFlip(small,{...large,width:0}),null);
  assert.equal(cropPreviewFlip({...small,x:NaN},large),null);
  assert.equal(cropPreviewFlip(small,{...large,width:1,height:1}),null);
});
