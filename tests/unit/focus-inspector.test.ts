import test from 'node:test';
import assert from 'node:assert/strict';
import { annotationMotion,annotationDelay } from '../../src/core/annotation-motion.ts';
import { relationshipScore,relationshipDisplayScore,compareRelationshipScores,relationshipWithinLimit,relationshipScoreText } from '../../src/core/relationship-score.ts';
test('focus motion has bounded delays independent of selection',()=>{
  assert.equal(annotationMotion.settle,150);
  assert.equal(annotationDelay(0,true),120);
  assert.equal(annotationMotion.stagger,60);
  assert.equal(annotationMotion.maxStagger,240);
  assert.equal(annotationDelay(1,true),180);
  assert.equal(annotationDelay(2,true),240);
  assert.equal(annotationDelay(3,true),300);
  assert.equal(annotationDelay(4,true),360);
  assert.equal(annotationDelay(200,true),360);
  assert.equal(annotationDelay(200,false),240);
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

test('legacy relationship scores use catalog metrics and the local cosine cutoff',()=>{
  const catalog=new Map([['s','cosine'],['l','l2'],['p','inner_product']]);
  const score=(space:string,distance:number)=>relationshipDisplayScore(relationshipScore('visual-embedding:'+space,{score_kind:'distance',raw_score:distance}),catalog);
  assert.deepEqual(score('s',0.3),{kind:'distance',space:'s',metric:'cosine',distance:0.3,maxDistance:0.3,rank:null});
  assert.equal(relationshipWithinLimit(score('s',0.3)),true);
  assert.equal(relationshipWithinLimit(score('s',0.30001)),false);
  assert.equal(relationshipWithinLimit(score('s',0.8)),false);
  assert.equal(relationshipWithinLimit(score('l',0.8)),true);
  assert.equal(relationshipWithinLimit(score('p',-0.2)),true);
  assert.equal(relationshipWithinLimit(score('unknown',0.8)),true);
  const fingerprint=relationshipScore('fingerprint',{hamming_distance:4});
  assert.equal(relationshipDisplayScore(fingerprint,catalog),fingerprint);
  const scores=[score('s',0.2),score('l',0.8),score('s',0.1),fingerprint];
  assert.deepEqual(scores.sort(compareRelationshipScores),[fingerprint,score('l',0.8),score('s',0.1),score('s',0.2)]);
});
