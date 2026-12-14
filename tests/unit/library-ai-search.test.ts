import test from 'node:test';
import assert from 'node:assert/strict';
import { bodyPolicy, classifyGatewayRoute } from '../../scripts/gateway-policy.ts';
import { parseRoute } from '../../src/app/route.ts';
import { AppError } from '../../src/core/errors.ts';
import { createLiveLibraryAPI, mapBooruPost, metadataPayload, validateNativeTags } from '../../src/features/library/live.ts';
import { buildSearchRequest, createLiveTextSearch, mapCatalog, mapTextSet, parseFeatures } from '../../src/features/search/live.ts';
import { createAssetViewerRead, createLiveAnalysisRead, mapEvidence } from '../../src/features/analysis/live.ts';
import { mapAsset, mapComparisons, mapRegions } from '../../src/features/analysis/evidence-model.ts';
import { postViewerEntry } from '../../src/features/library/viewer-source.ts';
import { mapStep } from '../../src/features/jobs/runtime.ts';
const asset='11111111-1111-4111-8111-111111111111', other='22222222-2222-4222-8222-222222222222', id='33333333-3333-4333-8333-333333333333', second='44444444-4444-4444-8444-444444444444';
const rawPost={instance_id:'test',id:7,rating:'s',tags:['old'],width:80,height:80,change:3,edit:{edit_tags:{supported:true},edit_source:{supported:false}},media:{preview:'/v1/booru/posts/7/media/preview',original:'https://bad.invalid/image'}};
const ref={instanceId:'test',postId:'7'};
const edit={expectedChange:3,addTags:['new'],removeTags:['old']};
const wireCatalog={spaces:[{id:'visual',dimension:3,metric:'cosine',members:[{profile_id:'q',role:'both',input_scopes:['full','text']}]},{id:'semantic',dimension:3,metric:'cosine',members:[{profile_id:'s',role:'both',input_scopes:['text','region'] }]}],rerank_profiles:[{id:'ranker',capability:'rerank'}]};
const catalog=mapCatalog(wireCatalog);
const target={spaceId:'visual',profileId:'q',scopes:['full'] as const};
const image={assetId:asset,revision:1,spaceId:'visual',originScope:'full' as const,scopes:['full'] as const};
const emptySet={id,candidates:[],ranking:[]};
const rawAsset={id:asset,current_revision:1,generation:1,lifecycle:'active',revisions:[{revision:1,lifecycle:'active',storage:{state:'stored'}}],links:{media_preview:`/v1/assets/${asset}/media/preview`,media_original:'https://bad.invalid/image'},tags:{booru_withheld:true,booru:{tags:['hidden']}}};
test('phase 2 exact gateway routes and bodyless refresh admission',()=>{
  const refresh=classifyGatewayRoute('POST',`/v1/assets/${asset}/analysis/refresh`);assert.ok(refresh);
  assert.deepEqual(bodyPolicy(refresh,{'idempotency-key':'intent'},'plan=p2-semantic-v5-refresh'),{ok:true,headers:{'Idempotency-Key':'intent'}});
  for(const q of ['plan=p2-semantic-v5','plan=p2-semantic-v5-refresh&plan=p2-semantic-v4-refresh','plan=p2-semantic-v5-refresh&external_transfer=approve'])assert.equal(bodyPolicy(refresh,{'idempotency-key':'intent'},q).ok,false);
  assert.equal(bodyPolicy(refresh,{},'plan=p2-semantic-v5-refresh').ok,false);
  assert.equal(bodyPolicy(refresh,{'content-length':'1','idempotency-key':'intent'},'plan=p2-semantic-v5-refresh').ok,false);
  assert.equal(classifyGatewayRoute('GET',`/v1/regions/${id}/crop`)?.response,'media');
  assert.equal(classifyGatewayRoute('POST',`/v1/assets/${asset}/transfer-approval`)?.access,'client');
  assert.equal(classifyGatewayRoute('POST','/v1/admin/users'),null);
  const patch=classifyGatewayRoute('PATCH','/v1/booru/posts/7');assert.ok(patch);assert.equal(bodyPolicy(patch,{'content-type':'application/json','content-length':'10'},'admin=true').ok,false);
});
test('native query bounds and metadata deltas do not accept metatags',()=>{
  assert.equal(validateNativeTags('cat -dog*'),'cat -dog*');
  for(const q of ['order:score','limit:20','md5:secret','x '.repeat(33),'漢'.repeat(350)])assert.throws(()=>validateNativeTags(q));
  assert.deepEqual(metadataPayload({...edit,source:'',rating:'safe'}),{expected_change:3,add_tags:['new'],remove_tags:['old'],source:'',rating:'s'});
  assert.throws(()=>metadataPayload({...edit,addTags:['rating:e']}));assert.throws(()=>metadataPayload({...edit,addTags:['old']}));
  assert.equal(mapBooruPost(rawPost).media?.original,null);
});
test('metadata edit checks revision and per-operation support; ambiguous write is not replayed',async()=>{
  let mutations=0;const api=createLiveLibraryAPI({async get(){return rawPost;},async patch(path,body){mutations++;assert.equal(path,'/v1/booru/posts/7');assert.deepEqual(body,{expected_change:3,add_tags:['new'],remove_tags:['old']});throw new AppError('acceptance_unknown','uncertain');}});
  await assert.rejects(api.updateMetadata(ref,{...edit,expectedChange:2}),{code:'conflict'});
  await assert.rejects(api.updateMetadata(ref,{...edit,source:'new'}),{code:'forbidden'});
  assert.equal(mutations,0);assert.equal((await api.updateMetadata(ref,edit)).kind,'ambiguous');assert.equal(mutations,1);
});
test('pool detail and upload history retain authorized identities',async()=>{
  const api=createLiveLibraryAPI({async get(path){return path==='/v1/booru/pools/9'?{id:9,name:'pool',page:1,post_count:1,posts:[rawPost]}:{receipts:[{idempotency_key:'key',job_id:id,state:'succeeded',plan_version:'p1-storage-v2',created_at:'2026-01-01'}],next_cursor:'next'};}});
  assert.deepEqual((await api.getPool('9',{limit:40})).posts.items[0]?.ref,ref);
  const history=await api.listHistory({limit:20});assert.equal(history.items[0]?.jobId,id);assert.equal(history.items[0]?.post,null);assert.equal(history.nextCursor,'next');
});
test('catalog-based search checks profiles and distinct multi-space scopes',()=>{
  assert.deepEqual(buildSearchRequest({mode:'single',text:'cat',target,limit:20},catalog,true),{path:'/v1/search/text',body:{space_id:'visual',query_profile_id:'q',scopes:['full'],text:'cat',top_k:20}});
  assert.throws(()=>buildSearchRequest({mode:'single',text:'cat',target,limit:20},catalog,false));
  assert.throws(()=>buildSearchRequest({mode:'multi',text:'cat',targets:[target,target],limit:20},catalog,true));
  const t={spaceId:'semantic',profileId:'s',scopes:['text'] as const};
  assert.deepEqual((buildSearchRequest({mode:'multi',text:'cat',targets:[target,t],limit:20},catalog,true).body as {targets:unknown[]}).targets,[{space_id:'visual',query_profile_id:'q',scopes:['full']},{space_id:'semantic',query_profile_id:'s',scopes:['text']}]);
  assert.throws(()=>buildSearchRequest({mode:'multi',text:'cat',targets:[target,{...t,scopes:['region']}],limit:20},catalog,true));
});
test('stored image query and hybrid use backend vector references, never bytes',()=>{
  assert.deepEqual(buildSearchRequest({mode:'image',image,limit:10},catalog,false),{path:'/v1/search/image',body:{space_id:'visual',asset_id:asset,revision:1,origin_scope:'full',scopes:['full'],top_k:10}});
  assert.equal(buildSearchRequest({mode:'hybrid',text:'cat',target,image,limit:10},catalog,true).path,'/v1/search/hybrid');
  assert.throws(()=>buildSearchRequest({mode:'image',image:{...image,revision:0},limit:10},catalog,false));
});
test('local structured request omits text and never calls catalog',async()=>{
  let calls=0;const api=createLiveTextSearch({async get(){assert.fail('local search must not read provider catalog');},async post(path,body){calls++;assert.equal(path,'/v1/search/text');assert.deepEqual(body,{top_k:10,adaptive:{intent:'structured',subject:{features:[{dimension:'appearance',tag:'red_eyes'}],relation:{kind:'holding',to:{kind:'object'}}}}});return {candidate_set:emptySet};}});
  await api.run({mode:'adaptive',text:'DO NOT SEND',adaptive:{intent:'structured',subject:{features:parseFeatures('appearance:red_eyes'),relation:{kind:'holding',to:{kind:'object'}}}},limit:10},false);assert.equal(calls,1);
  assert.throws(()=>parseFeatures('unknown:cat'));
  assert.throws(()=>buildSearchRequest({mode:'adaptive',text:'cat',adaptive:{intent:'auto',roles:['visual'],weights:{visual:0}},limit:10},catalog,true));
});
test('candidate ranking preserves components and only backend-visible ranking',()=>{
  const c={candidate_id:id,ordinal:1,asset_id:asset,revision:1,components:[{origin:'text',space_id:'visual',distance:.2,metric:'cosine'},{origin:'text',space_id:'semantic',distance:.8,metric:'cosine'}],assessment:{ranking_score:.3,upper_bound:.7,coverage:.5,signals:[{role:'visual',state:'missing',normalized_score:1}]}};
  const s=mapTextSet({id:other,candidates:[c,{...c,candidate_id:second,ordinal:2}],ranking:[second],hidden_candidates:1});assert.equal(s.items.length,1);assert.equal(s.items[0]?.candidateId,second);assert.equal(s.items[0]?.components.length,2);assert.equal(s.items[0]?.distance,null);assert.equal(s.items[0]?.assessment?.signals[0]?.score,null);assert.equal(s.hidden,1);
});
test('rerank sends explicit separate consent and no images',async()=>{
  let calls=0;const api=createLiveTextSearch({async get(path){return path==='/v1/system/ai'?{enabled:true,search:{}}:wireCatalog;},async post(path,body){calls++;assert.equal(path,`/v1/search/sets/${id}/rerank`);assert.deepEqual(body,{strategy:'text_query',profile_id:'ranker',query:'cat',with_images:false,required:false});return {candidate_set:emptySet};}});
  await assert.rejects(api.rerank(id,'ranker','cat',false));assert.equal(calls,0);await api.rerank(id,'ranker','cat',true);assert.equal(calls,1);
});
test('understanding preserves subject and facet evidence, not inferred identity',()=>{
  const o={id,asset_id:asset,revision:1,kind:'classification',source_kind:'provider',source_ref:'profile',lifecycle:'active',value:{understanding:{facets:[{dimension:'appearance',state:'unknown',tags:[]}]},subject_analysis:{subjects:[{id:'s1',kind:'character',box:[0,1,500,500],facets:[]}],relations:[]}}};
  const evidence=mapEvidence({observations:[o]},asset,1)[0];assert.equal(evidence?.understanding?.facets[0]?.state,'unknown');assert.deepEqual(evidence?.understanding?.subjects[0]?.box,[0,1,500,500]);assert.throws(()=>mapEvidence({observations:[o]},asset,2));
});
test('asset parser retains withheld tags and rejects arbitrary media URLs',()=>{
  const a=mapAsset(rawAsset,asset);assert.equal(a.booruTags,null);assert.equal(a.media.original,null);assert.equal(a.post,null);assert.equal(a.media.preview,`/v1/assets/${asset}/media/preview`);assert.throws(()=>mapAsset(rawAsset,other));
});
test('region binding is scoped to returned region; excluded comparisons carry no identity claim',()=>{
  const r={id,asset_id:asset,revision:1,outcome:'expanded',regions:[{id:second,set_id:id,label:'object',box:{x:0,y:1,w:20,h:20},score_kind:'detector',output:{artifact_id:other,embedding_status:'stored'}}],subject_bindings:[{subject_ref:'s1',region_id:second,snapshot_id:other,iou:.8,method:'iou'}]};
  assert.equal(mapRegions({region_sets:[r]},asset,1)[0]?.regions[0]?.crop,`/v1/regions/${second}/crop`);assert.throws(()=>mapRegions({region_sets:[r]},asset,2));
  const c=mapComparisons({comparison_runs:[{origin:{asset_id:asset,revision:1},pairs:[{id,a:{asset_id:asset,revision:1},b:{asset_id:other,revision:1},state:'succeeded',real_person_excluded:true,judgments:[{dimension:'character',verdict:'same'}]}]}]},asset,1);assert.deepEqual(c.items[0]?.judgments,[]);
});
test('refresh checks current revision and active transfer approval and sends one idempotent request',async()=>{
  let calls=0,active=false;const api=createLiveAnalysisRead({async get(path){return path.endsWith('/transfer-approval')?{asset_id:asset,active,scope:'external_model'}:rawAsset;},async post(path,body,_ctx,options){calls++;assert.equal(path,`/v1/assets/${asset}/analysis/refresh`);assert.equal(body,undefined);assert.deepEqual(options,{query:{plan:'p2-semantic-v5-refresh'},idempotencyKey:'intent'});return {id,asset:{id:asset,revision:1},plan_version:'p2-semantic-v5-refresh'};}});
  await assert.rejects(api.refresh(asset,1,'p2-semantic-v5-refresh','intent',true),{code:'forbidden'});active=true;await assert.rejects(api.refresh(asset,2,'p2-semantic-v5-refresh','intent',true),{code:'conflict'});assert.equal(calls,0);assert.equal((await api.refresh(asset,1,'p2-semantic-v5-refresh','intent',true)).jobId,id);assert.equal(calls,1);
});
test('new capacity counters are independent of attempts and old snapshots stay compatible',()=>{
  const raw={id,name:'embed',state:'retry_wait',attempt:3,capacity_deferrals:2,retry_budget_used:1,blocked:{reason:'waiting_for_provider_capacity',since:'2026-12-08T00:00:00Z'}};const s=mapStep(raw,10);assert.equal(s.attempts,3);assert.equal(s.capacityDeferrals,2);assert.equal(s.retryBudgetUsed,1);assert.equal(s.blockedReason,'waiting_for_provider_capacity');assert.equal(mapStep({name:'embed',state:'queued',attempt:0},0).capacityDeferrals,null);
});
test('pool and asset detail routes distinguish revisions from identity',()=>{
  assert.deepEqual(parseRoute('/pools/7'),{page:'pool',id:'7'});assert.deepEqual(parseRoute(`/asset/${asset}?revision=2`),{page:'asset',id:asset,revision:2});assert.deepEqual(parseRoute(`/asset/${asset}?revision=0`),{page:'not-found'});
});

test('viewer projects advertised original without requesting image bytes; inactive or unstored assets expose no media',async()=>{
  const original='/v1/assets/'+asset+'/media/original';
  const source={...rawAsset,links:{...rawAsset.links,media_original:original}};
  const calls:string[]=[];
  const read=createAssetViewerRead({get:async(path:string)=>{calls.push(path);if(path.endsWith('/snapshot'))throw new AppError('not_found','No snapshot');return source;}});
  const image=await read(asset,1,'fixture',new AbortController().signal);
  assert.equal(image.original,original);
  assert.deepEqual(calls,['/v1/assets/'+asset,'/v1/assets/'+asset+'/snapshot']);
  assert.equal(mapAsset({...source,lifecycle:'deleted'},asset).media.original,null);
  assert.equal(mapAsset({...source,revisions:[{revision:1,lifecycle:'active',storage:{state:'pending'}}]},asset).media.preview,null);
  assert.equal(mapAsset({...source,revisions:[{revision:1,lifecycle:'superseded',storage:{state:'stored'}}]},asset).media.original,null);
  const post=mapBooruPost({...rawPost,media:{...rawPost.media,original:'/v1/booru/posts/7/media/original'}});
  const api=createLiveLibraryAPI({get:async()=>({...rawPost,media:{...rawPost.media,original:'/v1/booru/posts/7/media/original'}})});
  const viewed=await postViewerEntry(api,post).read(new AbortController().signal);
  assert.equal(viewed.original,'/v1/booru/posts/7/media/original');
});
