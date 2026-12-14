import test from 'node:test';
import assert from 'node:assert/strict';
import { boundView,containSize,fitView,pixelZoom,zoomAt,zoomRange } from '../../src/core/media-viewport.ts';

test('fit preserves aspect ratio for landscape, portrait and small samples',()=>{
  const viewport={width:800,height:600};
  assert.deepEqual(containSize(viewport,{width:1600,height:900}),{width:800,height:450});
  assert.deepEqual(containSize(viewport,{width:900,height:1800}),{width:300,height:600});
  assert.deepEqual(containSize(viewport,{width:40,height:20}),{width:800,height:400});
  assert.equal(containSize({width:0,height:600},{width:40,height:20}),null);
});
test('original pixels are independent of fit and may be smaller or larger',()=>{
  const fit={width:800,height:400};
  assert.equal(pixelZoom(fit,{width:4000,height:2000}),5);
  assert.equal(pixelZoom(fit,{width:40,height:20}),.05);
  assert.deepEqual(zoomRange(fit,{width:40,height:20}),{min:.05,max:8});
  assert.deepEqual(zoomRange(fit,{width:16000,height:8000}),{min:1,max:20});
});
test('pan is bounded by actual image geometry, not its letterbox',()=>{
  const viewport={width:800,height:600},fit={width:800,height:450};
  assert.deepEqual(boundView({zoom:2,x:900,y:-900},viewport,fit),{zoom:2,x:400,y:-150});
  assert.deepEqual(boundView({zoom:1,x:50,y:50},viewport,fit),fitView);
  assert.deepEqual(boundView({zoom:.5,x:50,y:50},viewport,fit),{zoom:.5,x:0,y:0});
});
test('pointer zoom preserves the anchor until a real image boundary',()=>{
  const viewport={width:800,height:600},fit={width:800,height:450};
  assert.deepEqual(zoomAt(fitView,2,{x:100,y:50},viewport,fit),{zoom:2,x:-100,y:-50});
  assert.deepEqual(zoomAt(fitView,2,{x:500,y:500},viewport,fit),{zoom:2,x:-400,y:-150});
});
