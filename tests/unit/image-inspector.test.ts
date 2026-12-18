import test from 'node:test';
import assert from 'node:assert/strict';
import { groupTags, literalTag, selectedQuery, galleryTagSummary } from '../../src/features/library/tag-presentation.ts';
import { mapSnapshot, mapSnapshotContent } from '../../src/features/analysis/snapshot-model.ts';
import { imageDimensions, missingDimensions, facetStateLabel,subjectPosition,visibleFacets } from '../../src/features/analysis/understanding-presentation.ts';
const asset='00000000-0000-4000-8000-000000000001', snap='00000000-0000-4000-8000-000000000002', obs='00000000-0000-4000-8000-000000000003';
const provenance={observation_id:obs,source_kind:'model',source_ref:'vision-v3'};
const raw={id:snap,asset_id:asset,revision:2,version:1,policy_version:'fusion-v1',observation_ids:[obs],content:{caption:{...provenance,text:'Adopted caption'},tags:[{tag:'night',namespace:'booru',state:'accepted_by_policy',evidence:[{...provenance,raw_score:.93421,score_kind:'uncalibrated',passes:true,independent:true}]}],tag_candidates:[{tag:'cold_light',namespace:'booru',state:'candidate',evidence:[]}],suppressed_tags:[{tag:'red_hair',namespace:'booru',state:'rejected_by_human',evidence:[]}],classifications:[{...provenance,value:{taxonomy:'vision-taxonomy-v2',understanding:{content_kind:'scene',real_person_count:'none',fictional_character_count:'one',facets:[{dimension:'appearance',state:'unknown',tags:[]},{dimension:'clothing',state:'present',tags:['black_dress']}],impressions:[{kind:'atmosphere',tags:['quiet'],description:'Quiet mood',evidence_tags:['black_dress']}]},subject_analysis:{coverage:'visible',subjects:[{id:'s1',kind:'character',box:[1,2,300,400],facets:[]}],relations:[]}}}],entities:[{ref:{entity_type:'character',namespace:'booru',name:'candidate_character'},state:'candidate',observation_ids:[obs]}]}};
test('Booru tag groups preserve canonical names, order, unknown classification and filtering',()=>{
  const types={artist_name:'artist',series:'copyright',white_hair:'general',other:'future'};
  const tags=['white_hair','other','series','artist_name','untyped','white_hair'];
  assert.deepEqual(groupTags(tags,types).map(g=>g.type),['artist','copyright','general','future','untyped']);
  assert.deepEqual(groupTags(tags,types,'white hair'),[{type:'general',tags:['white_hair']}]);
  assert.deepEqual(groupTags(['constructor','__proto__']),[{type:'untyped',tags:['constructor','__proto__']}]);
});
test('literal tag selection preserves spelling and polarity, rejects query operators and stale tags',()=>{
  for(const bad of ['-night','~night','order:score','a*b','a?b','two tags','\u0000',''])assert.equal(literalTag(bad),false);
  assert.equal(selectedQuery(new Map([['white_hair','include'],['night','exclude'],['order:score','include'],['stale','include']]),['white_hair','night','order:score']),'white_hair -night');
  const many=Array.from({length:33},(_,i)=>`tag_${i}`);
  assert.equal(selectedQuery(new Map(many.map(t=>[t,'include'] as const)),many),null);
  const wide=['字'.repeat(200),'文'.repeat(200)];
  assert.equal(selectedQuery(new Map(wide.map(t=>[t,'include'] as const)),wide),null);
});
test('gallery summaries do not imply hidden tags were removed',()=>{
  assert.equal(galleryTagSummary(['white_hair','white_hair','night','city','sky','moon']),'white hair · night · city · sky +1');
});
test('snapshot mapping keeps adopted caption, candidate/suppressed lists and exact source evidence separate',()=>{
  const s=mapSnapshot(raw,asset,2);
  assert.equal(s.content?.caption?.text,'Adopted caption');
  assert.equal(s.content?.caption?.observationId,obs);
  assert.equal(s.content?.tags?.[0]?.evidence[0]?.rawScore,.93421);
  assert.equal(s.content?.candidates?.[0]?.tag,'cold_light');
  assert.equal(s.content?.suppressed?.[0]?.state,'rejected_by_human');
  assert.equal(s.content?.entities?.[0]?.state,'candidate');
  assert.throws(()=>mapSnapshot(raw,asset,1));
});
test('snapshot classifications preserve missing vs explicit states and local subject scope',()=>{
  const u=mapSnapshot(raw,asset,2).content?.classifications?.[0]?.understanding;
  assert.ok(u);assert.equal(u.facets[0]?.state,'unknown');assert.equal(facetStateLabel.unknown,'不確定');
  assert.equal(u.subjects[0]?.id,'s1');assert.deepEqual(u.subjects[0]?.box,[1,2,300,400]);
  assert.equal(u.impressions[0]?.description,'Quiet mood');assert.equal(missingDimensions(u.facets,imageDimensions).length,11);
  assert.ok(missingDimensions(u.facets,imageDimensions).includes('subjects'));assert.ok(!missingDimensions(u.facets,imageDimensions).includes('appearance'));
});
test('old snapshots and missing lists remain unavailable, not invented empty evidence',()=>{
  const {content:_content,...legacy}=raw;
  assert.equal(mapSnapshot(legacy,asset,2).content,null);
  assert.equal(mapSnapshotContent({})?.classifications,null);
  assert.deepEqual(mapSnapshotContent({classifications:[]})?.classifications,[]);
  assert.throws(()=>mapSnapshotContent({classifications:[{...provenance,value:{subject_analysis:{subjects:[{id:'s1',kind:'character'},{id:'s1',kind:'character'}]}}}]}));
});

test('subject position has finite bounded CSS geometry and rejects invalid proposals',()=>{
  assert.deepEqual(subjectPosition([10,20,300,400]),{left:1,top:2,width:29,height:38});
  assert.deepEqual(subjectPosition([0,0,1000,1000]),{left:0,top:0,width:100,height:100});
  assert.deepEqual(subjectPosition([999,999,1000,1000]),{left:99.9,top:99.9,width:0.1,height:0.1});
  for(const box of [null,undefined,[],[0,0,10],[0,0,0,10],[10,0,2,10],[-1,0,2,10],[0,0,1001,20],[0,0,NaN,20],[0,0,Infinity,20],[0.5,0,2,10]])assert.equal(subjectPosition(box),null);
});

test('main facet lists omit absent, inapplicable, unknown and empty dimensions without altering evidence',()=>{
  const facets=[{dimension:'appearance',state:'present',tags:['soft','white']},{dimension:'clothing',state:'not_applicable',tags:[]},{dimension:'actions',state:'absent',tags:[]},{dimension:'expression',state:'unknown',tags:[]},{dimension:'objects',state:'present',tags:[]},{dimension:'style',state:'present',tags:['   ']}] as const;
  const before=JSON.stringify(facets);
  assert.deepEqual(visibleFacets(facets),[facets[0]]);
  assert.deepEqual(visibleFacets(facets.slice(1)),[]);
  assert.equal(JSON.stringify(facets),before);
  assert.equal(missingDimensions(facets,['appearance','text']).join(','),'text');
});
