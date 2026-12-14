import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizedSubjectBox,annotationPercent,validAnnotationBox } from '../../src/core/image-annotation.ts';
test('whole-image subject coordinates round out to oriented original pixels',()=>{
  assert.deepEqual(normalizedSubjectBox([10,20,300,400],{width:60,height:80}),{x:0,y:1,w:18,h:31});
  assert.deepEqual(normalizedSubjectBox([0,0,1000,1000],{width:1216,height:832}),{x:0,y:0,w:1216,h:832});
});
test('invalid and out-of-bounds coordinates are not drawn',()=>{
  const s={width:60,height:80};
  for(const box of [null,[],[0,0,1001,1000],[30,0,10,1000],[0,0,NaN,1000]])assert.equal(normalizedSubjectBox(box,s),null);
  assert.equal(validAnnotationBox(s,{x:55,y:0,w:30,h:40}),false);
  assert.deepEqual(annotationPercent(s,{x:30,y:0,w:30,h:40}),{left:'50%',top:'0%',width:'50%',height:'50%'});
});
