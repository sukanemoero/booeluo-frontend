import test from 'node:test';
import assert from 'node:assert/strict';
import { readContentRating, readRatingTagEvidence } from '../../src/core/content-rating.ts';
import { isRefreshPlan, type RefreshPlan } from '../../src/core/analysis-refresh.ts';
import { planSelectable, preferredUploadPlan } from '../../src/core/upload-plans.ts';
import { mapUploadPlanCatalog } from '../../src/features/system/ai-catalog.ts';
import { mapSnapshotContent } from '../../src/features/analysis/snapshot-model.ts';
import { createLiveAnalysisRead, mapEvidence } from '../../src/features/analysis/live.ts';
import { bodyPolicy, classifyGatewayRoute } from '../../scripts/gateway-policy.ts';
import type { JsonClient } from '../../src/infrastructure/http/client.ts';

const grade = { rating: 'questionable', analysis_state: 'succeeded', detail_state: 'succeeded', schema_version: 1 };
const read = (categories: unknown) => readContentRating({ nsfw: { ...grade, categories } });
const asset = '11111111-1111-4111-8111-111111111111';
const observation = '22222222-2222-4222-8222-222222222222';
const job = '33333333-3333-4333-8333-333333333333';
const refresh: RefreshPlan = 'p2-content-rating-refresh-v2';
const path = `/v1/assets/${asset}/analysis/refresh`;

test('bounded optional category projection never changes the grade or infers ordinary tags', () => {
  assert.deepEqual(read(['sexual_suggestiveness', 'nudity'])?.categories, ['nudity', 'sexual_suggestiveness']);
  assert.deepEqual(read(['adult_content', 'nudity', 'sexual_activity', 'sexualized_attire', 'sexual_suggestiveness'])?.categories,
    ['adult_content', 'nudity', 'sexual_activity', 'sexual_suggestiveness', 'sexualized_attire']);
  for (const invalid of [undefined, null, [], {}, 'nudity', ['nudity','nudity'], ['ecchi'], ['nudity','ecchi'], [123], Array(6).fill('nudity')]) {
    const summary = read(invalid);
    assert.equal(summary?.rating, 'questionable');
    assert.equal(summary?.detailState, 'succeeded');
    assert.equal(summary?.categories, undefined);
  }
  for (const rating of ['general', 'sensitive']) {
    assert.equal(readContentRating({ nsfw: { ...grade, rating, detail_state:'skipped', categories:['nudity'] } })?.categories, undefined);
  }
  assert.equal(readContentRating({ nsfw: { ...grade, detail_state:'failed', categories:['nudity'] } })?.categories, undefined);
  assert.equal(readContentRating({ nsfw: { ...grade, schema_version:2, categories:['nudity'] } }), null);
  assert.equal(readContentRating({ tags:['nudity','ecchi'] }), null);
});

test('snapshot keeps validated category provenance without promoting ordinary or suppressed tags', () => {
  const base = { observation_id:observation, source_kind:'model', source_ref:'rating-v1', independent:true, score_kind:'none', passes:false };
  const category = { ...base, origin:'content_rating', category:'nudity', category_source:'normalized_vision_tag', normalized_from:'nude' };
  const candidate = (tag:string, evidence:unknown) => ({ namespace:'general', tag, state:'model_unscored', evidence:[evidence] });
  const snap = mapSnapshotContent({ nsfw:{...grade,categories:['nudity']}, tags:[], tag_candidates:[candidate('nudity', category), candidate('ecchi', base), candidate('nudity', {...base, origin:'vision'}), candidate('nudity', {...category, independent:false})], suppressed_tags:[{...candidate('adult_content',{...category, category:'adult_content',category_source:'model_category'}),state:'rejected_by_human'}] });
  assert.deepEqual(snap?.nsfw?.categories,['nudity']);
  assert.deepEqual(snap?.candidates?.[0]?.evidence[0]?.ratingEvidence,{category:'nudity',source:'normalized_vision_tag',normalizedFrom:'nude'});
  for (const i of [1,2,3]) assert.equal(snap?.candidates?.[i]?.evidence[0]?.ratingEvidence,undefined);
  assert.equal(snap?.suppressed?.[0]?.state,'rejected_by_human');
  assert.equal(snap?.tags?.length,0);
  assert.equal(mapSnapshotContent({tag_candidates:[candidate('nudity',category)]})?.nsfw,undefined);
  assert.equal(readRatingTagEvidence({...category,normalized_from:'ecchi'},'nudity')?.normalizedFrom,null);
  assert.equal(readRatingTagEvidence(category,'ecchi'),null);
});

test('dedicated observations remain separate from ordinary understanding and current snapshot', () => {
  const o = { id:observation, asset_id:asset, revision:2, source_kind:'model', source_ref:'rating-v1', lifecycle:'active', score_kind:'none', raw_score:null };
  const mapped = mapEvidence({observations:[{...o,kind:'content_rating',value:{nsfw:grade}},{...o,kind:'tag',value:{tag:'nudity',origin:'content_rating',category_source:'model_category'}},{...o,kind:'tag',value:{tag:'nudity',origin:'vision'}}]},asset,2);
  assert.match(mapped[0]!.text,/Questionable/);
  assert.equal(mapped[0]?.nsfw?.rating,'questionable');
  assert.equal(mapped[0]?.classification,null);
  assert.equal(mapped[0]?.understanding,null);
  assert.deepEqual(mapped[1]?.ratingEvidence,{category:'nudity',source:'model_category',normalizedFrom:null});
  assert.equal(mapped[2]?.ratingEvidence,undefined);
});

test('v6 upload is explicitly advertised and still requires transfer approval', () => {
  const raw = { enabled:true, default_plan:'p2-semantic-v6', plans:[{version:'p1-storage-v2',ai:false,available:true},{version:'p2-semantic-v6',ai:true,available:true},{version:'p2-semantic-v7',ai:true,available:true}] };
  const catalog = mapUploadPlanCatalog(raw);
  assert.equal(catalog.plans.length,2);
  assert.equal(preferredUploadPlan(catalog,true),'p2-semantic-v6');
  assert.equal(planSelectable(catalog,'p2-semantic-v6',false),false);
  assert.equal(planSelectable(null,'p2-semantic-v6',true),false);
  assert.equal(planSelectable(mapUploadPlanCatalog({...raw,enabled:false}),'p2-semantic-v6',true),false);
  const route = classifyGatewayRoute('POST','/v1/uploads')!;
  const h = {'content-type':'image/png','content-length':'1024','idempotency-key':'test'};
  assert.equal(bodyPolicy(route,h,'plan=p2-semantic-v6').ok,false);
  assert.equal(bodyPolicy(route,h,'plan=p2-semantic-v6&external_transfer=approve&writeback=false').ok,true);
  assert.equal(bodyPolicy(route,h,'plan=p2-semantic-v7&external_transfer=approve').ok,false);
});

test('gateway permits only reviewed no-body refresh plans and one idempotency key', () => {
  const route = classifyGatewayRoute('POST',path)!;
  assert.equal(route.access,'client');
  const h = {'idempotency-key':'fixture'};
  assert.equal(isRefreshPlan(refresh),true);
  assert.equal(bodyPolicy(route,h,`plan=${refresh}`).ok,true);
  assert.equal(bodyPolicy(route,h,'plan=p2-semantic-v5-refresh').ok,true);
  for (const query of ['', 'plan=p2-content-rating-refresh-v1', `plan=${refresh}&plan=${refresh}`, `plan=${refresh}&revision=2`, 'plan=unknown']) assert.equal(bodyPolicy(route,h,query).ok,false);
  assert.equal(bodyPolicy(route,{},`plan=${refresh}`).ok,false);
  assert.equal(bodyPolicy(route,{...h,'content-length':'1'},`plan=${refresh}`).ok,false);
});

test('dedicated refresh rechecks current stored revision and live approval before one POST', async () => {
  let current=2, stored=true, approved=true, receiptRevision=2;
  let calls=0;
  const http: JsonClient = {
    async get(p) {
      if(p===`/v1/assets/${asset}`) return {id:asset,current_revision:current,generation:1,lifecycle:'active',revisions:[{revision:current,lifecycle:'active',storage:{state:stored?'stored':'staged'}}]};
      if(p===`/v1/assets/${asset}/transfer-approval`) return {asset_id:asset,scope:'external_model',active:approved};
      throw new Error('Unexpected GET');
    },
    async post(p, body, _ctx, opts) {
      calls++;
      assert.equal(p,path); assert.equal(body,undefined);
      assert.deepEqual(opts,{query:{plan:refresh},idempotencyKey:'fixture'});
      return {id:job,asset:{id:asset,revision:receiptRevision},plan_version:refresh};
    }
  };
  const api=createLiveAnalysisRead(http);
  const submit=(confirmed=true)=>api.refresh(asset,2,refresh,'fixture',confirmed);
  await assert.rejects(submit(false),{code:'validation'});
  current=3;await assert.rejects(submit(),{code:'conflict'});current=2;
  stored=false;await assert.rejects(submit(),{code:'conflict'});stored=true;
  approved=false;await assert.rejects(submit(),{code:'forbidden'});approved=true;
  assert.equal(calls,0);
  assert.deepEqual(await submit(),{jobId:job,plan:refresh,revision:2});
  assert.equal(calls,1);
  receiptRevision=3;await assert.rejects(submit(),{code:'acceptance_unknown'});
  assert.equal(calls,2);
});
