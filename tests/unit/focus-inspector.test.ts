import test from 'node:test';
import assert from 'node:assert/strict';
import { annotationMotion,annotationDelay } from '../../src/core/annotation-motion.ts';
import { relationshipScore,relationshipWithinLimit,relationshipScoreText } from '../../src/core/relationship-score.ts';
test('focus motion has bounded delays independent of selection',()=>{
  assert.equal(annotationMotion.settle,150);
  assert.equal(annotationDelay(0,true),120);
  assert.equal(annotationDelay(1,true),145);
  assert.equal(annotationDelay(200,true),220);
  assert.equal(annotationDelay(200,false),100);
});
test('scores retain metric and space and only compare an explicit raw cutoff',()=>{
  const close=relationshipScore('visual-embedding:s',{score_kind:'distance',raw_score:0.041,metric:'cosine',max_distance:0.3,rank:0});
  assert.deepEqual(close,{kind:'distance',space:'s',metric:'cosine',distance:0.041,maxDistance:0.3,rank:0});
  assert.equal(relationshipWithinLimit(close),true);
  assert.equal(relationshipScoreText(close!),'距離 0.041');
  assert.equal(relationshipWithinLimit(relationshipScore('visual-embedding:s',{score_kind:'distance',raw_score:0.31,max_distance:0.3})),false);
  assert.equal(relationshipWithinLimit(relationshipScore('visual-embedding:s',{score_kind:'distance',raw_score:-0.8,metric:'inner_product',max_distance:-0.7})),true);
  assert.equal(relationshipWithinLimit(relationshipScore('visual-embedding:s',{score_kind:'distance',raw_score:20})),true);
  assert.equal(relationshipScore('visual-embedding:s',{score_kind:'distance',raw_score:NaN}),null);
  assert.equal(relationshipScore('visual-embedding:s',{score_kind:'distance',raw_score:0.1,space_id:'other'}),null);
  assert.deepEqual(relationshipScore('fingerprint',{hamming_distance:3,mean_absolute_rgb_error:2}),{kind:'fingerprint',hamming:3,rgbError:2});
});
