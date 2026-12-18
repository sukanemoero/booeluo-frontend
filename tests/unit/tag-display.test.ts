import test from 'node:test';
import assert from 'node:assert/strict';
import { tagCategory,groupNamespacedTags,readableTag,qualifiedTag } from '../../src/core/tag-display.ts';
test('known namespaces have distinct palette tones and unknown values stay neutral',()=>{
  const known=['artist','copyright','character','general','circle','faults','meta'];
  assert.equal(new Set(known.map(n=>tagCategory(n).tone)).size,known.length);
  assert.deepEqual(tagCategory('general'),{label:'一般',tone:'general'});
  for(const namespace of ['booru','future','constructor','__proto__',''])assert.equal(tagCategory(namespace).tone,'neutral');
  assert.equal(tagCategory('future').label,'future');
});
test('group by exact namespace; never merge tags across categories or parse literal colons',()=>{
  const input=Object.freeze([{namespace:'general',tag:'blue_bow'},{namespace:'character',tag:'blue_bow'},{namespace:'general',tag:'blue_bow'},{namespace:'future',tag:'x:y'},{namespace:'',tag:'night'}]);
  const original=JSON.stringify(input);
  assert.deepEqual(groupNamespacedTags(input),[{namespace:'character',tags:['blue_bow']},{namespace:'general',tags:['blue_bow']},{namespace:'',tags:['night']},{namespace:'future',tags:['x:y']}]);
  assert.equal(JSON.stringify(input),original);
  assert.equal(readableTag('blue_bow'),'blue bow');
  assert.equal(qualifiedTag(input[0]!), 'general:blue_bow');
  assert.equal(qualifiedTag(input[3]!), 'future:x:y');
  assert.equal(qualifiedTag(input[4]!), 'night');
});
