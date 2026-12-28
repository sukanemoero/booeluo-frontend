import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { bodyPolicy, classifyGatewayRoute } from '../../scripts/gateway-policy.ts';
import { createCoreLibraryAPI } from '../../src/features/library/core-live.ts';
import { createCoreUploadAPI } from '../../src/features/upload/core-live.ts';
import { classifyCoreRoute, validateCoreQuery } from '../../scripts/bff/core-policy.ts';

describe('Core-mode library & credential BFF routes', () => {
  it('allows credential upload/metadata/revoke via client access', () => {
    const up = classifyGatewayRoute('POST', '/v1/credentials/openai-main');
    assert.ok(up);
    assert.equal(up.access, 'client');
    assert.equal(up.body, 'json');

    const meta = classifyGatewayRoute('GET', '/v1/credentials/openai-main/metadata');
    assert.ok(meta);
    assert.equal(meta.access, 'client');

    const rev = classifyGatewayRoute('POST', '/v1/credentials/openai-main/revoke');
    assert.ok(rev);
    assert.equal(rev.access, 'client');
  });

  it('CoreLibraryAPI targets /core/v1/posts and /core/v1/posts/:id/tags/additive', async () => {
    const calls: string[] = [];
    const api = createCoreLibraryAPI({
      async get(path) {
        calls.push(`GET ${path}`);
        if (path === '/core/v1/posts') {
          return {
            items: [{
              id: 7, md5: 'abc', file_ext: 'png', file_size: 100,
              width: 10, height: 10, rating: 's', status: 'active',
              tags: ['cat'], score: 0, created_at: '2026-12-26T00:00:00Z',
            }],
            next: null,
          };
        }
        return {
          id: 7, md5: 'abc', file_ext: 'png', file_size: 100,
          width: 10, height: 10, rating: 's', status: 'active',
          tags: ['cat', 'cute'], score: 0, created_at: '2026-12-26T00:00:00Z',
        };
      },
      async post(path) {
        calls.push(`POST ${path}`);
        return { post_id: 7, tags: ['cat', 'cute'], added: ['cute'], skipped: [] };
      },
    });
    const page = await api.listPosts({ tags: 'cat', sort: 'newest', limit: 20 });
    assert.equal(page.items.length, 1);
    assert.equal(page.items[0]?.media?.preview, '/core/v1/posts/7/preview');
    assert.equal(page.items[0]?.media?.original, '/core/v1/posts/7/original');
    await api.updateMetadata({ instanceId: 'core', postId: '7' }, { addTags: ['cute'], removeTags: [], expectedChange: 0 });
    assert.ok(calls.includes('GET /core/v1/posts'));
    assert.ok(calls.includes('POST /core/v1/posts/7/tags/additive'));
  });
});

describe('Core direct-ingestion receipt reconciliation', () => {
  it('accepts only the exact bounded lookup query through the gateway', () => {
    const decision = classifyCoreRoute('GET', '/core/v1/ingestions');
    assert.equal(decision.kind, 'allow');
    if (decision.kind !== 'allow') return;
    assert.equal(validateCoreQuery(decision.route, 'idempotency_key=upload-1'), true);
    for (const bad of ['idempotency_key=', 'idempotency_key=x&idempotency_key=y', 'idempotency_key=x&user_id=7', 'idempotency_key=%20', 'idempotency_key%5B%5D=x']) {
      assert.equal(validateCoreQuery(decision.route, bad), false, bad);
    }
  });
  it('looks up exact receipts instead of scanning history and does not complete a pending upload', async () => {
    const key = 'upload-1';
    let status = 'pending';
    let returnedKey = key;
    const api = createCoreUploadAPI({
      async get(path, query) {
        assert.equal(path, '/core/v1/ingestions');
        assert.deepEqual(query, { idempotency_key: key });
        return { items: [{ ingestion_id: 'ingestion-1', idempotency_key: returnedKey, status, post_id: status === 'published' ? 7 : null }] };
      },
    });
    assert.equal(await api.lookupReceipt(key), null);
    status = 'published';
    returnedKey = 'another-upload';
    assert.equal(await api.lookupReceipt(key), null);
    returnedKey = key;
    const receipt = await api.lookupReceipt(key);
    assert.equal(receipt?.idempotencyKey, key);
    assert.equal(receipt?.plan, 'core-direct-ingestion');
    assert.equal(receipt?.resolvedAssetId, '7');
    assert.equal(receipt?.state, 'published');
  });
});

describe('Native Core media identity-only links',()=>{
  it('allows only bounded body-free link routes',()=>{
    const path='/v1/core/posts/7/asset-link';
    for(const method of ['GET','POST']){
      const route=classifyGatewayRoute(method,path);
      assert.ok(route);assert.equal(route.operation,'native-media-link');assert.equal(route.body,'none');
      assert.equal(bodyPolicy(route,{},'').ok,true);
      assert.equal(bodyPolicy(route,{'content-length':'10'},'').ok,false);
      assert.equal(bodyPolicy(route,{},'sha256=caller').ok,false);
    }
    assert.equal(classifyGatewayRoute('DELETE',path),null);
    assert.equal(classifyGatewayRoute('POST','/v1/core/posts/0/asset-link'),null);
  });
  it('never exposes an identity-only link as a ready Processing asset',async()=>{
    const ref={instanceId:'core',postId:'7'};
    const source={schema_version:1,post_id:7,ingestion_id:'11111111-1111-4111-8111-111111111111',media_revision:1,
      sha256:'a'.repeat(64),file_size:123,content_type:'image/png'};
    const raw={state:'unlinked',analysis_ready:false,source};
    let response:unknown=raw;
    const api=createCoreLibraryAPI({
      async get(path){assert.equal(path,'/v1/core/posts/7/asset-link');return response;},
      async post(path,body){assert.equal(path,'/v1/core/posts/7/asset-link');assert.equal(body,undefined);return response;},
    });
    assert.equal((await api.getNativeMediaLink!(ref)).assetId,null);
    response={...raw,state:'linked',asset_id:'22222222-2222-4222-8222-222222222222',asset_revision:1,generation:1};
    assert.equal((await api.linkNativeMedia!(ref)).analysisReady,false);
    response={...raw,analysis_ready:true};
    await assert.rejects(api.getNativeMediaLink!(ref));
    response={...raw,state:'linked',asset_id:'22222222-2222-4222-8222-222222222222',asset_revision:1,generation:1,
      analysis_ready:true,transfer_approved:false};
    const ready=await api.getNativeMediaLink!(ref);
    assert.equal(ready.analysisReady,true);assert.equal(ready.transferApproved,false);
    assert.equal(ready.snapshot,null);
    response={...raw,source:{...source,post_id:8}};
    await assert.rejects(api.getNativeMediaLink!(ref));
    await assert.rejects(api.getNativeMediaLink!({...ref,instanceId:'other'}),{code:'validation'});
  });
});


describe('Native similarity uses only pinned stored vectors',()=>{
  it('allows bounded read-only POST and hides internal Core source checks',()=>{
    const path='/v1/core/posts/7/similar',route=classifyGatewayRoute('POST',path);
    assert.ok(route);assert.equal(route.operation,'native-similar');
    const headers={'content-type':'application/json','content-length':'100'};
    assert.equal(bodyPolicy(route,headers,'').ok,true);
    assert.equal(bodyPolicy(route,headers,'asset_id=other').ok,false);
    assert.equal(bodyPolicy(route,{...headers,'content-length':'1025'},'').ok,false);
    assert.equal(classifyGatewayRoute('GET',path),null);
    assert.equal(classifyCoreRoute('POST','/core/v1/analysis-sources').kind,'deny');
  });
  it('checks the returned origin, revision, role and unique ranked post IDs',async()=>{
    const ref={instanceId:'core',postId:'7'},req={resourceId:12,revisionId:45,role:'semantic' as const,topK:20};
    const fixture={origin_post_id:7,core_resource_id:12,core_revision_id:45,role:'semantic',complete:false,hits:[{post_id:8,distance:0.2}]};
    let response:unknown=fixture;
    const api=createCoreLibraryAPI({
      async get(){throw Error('unexpected get');},
      async post(path,body){assert.equal(path,'/v1/core/posts/7/similar');assert.deepEqual(body,{core_resource_id:12,core_revision_id:45,role:'semantic',top_k:20});return response;}
    });
    assert.deepEqual((await api.nativeSimilar!(ref,req)).hits,[{postId:'8',distance:0.2}]);
    for(const bad of [{...fixture,core_revision_id:46},{...fixture,hits:[{post_id:7,distance:0}]},{...fixture,hits:[{post_id:8,distance:0.3},{post_id:8,distance:0.4}]},{...fixture,hits:[{post_id:8,distance:0.3},{post_id:9,distance:0.1}]}]){
      response=bad;await assert.rejects(api.nativeSimilar!(ref,req));
    }
  });
});


it('supports whole-image similarity without a semantic snapshot or new inference',async()=>{
  const ref={instanceId:'core',postId:'7'};
  const req={resourceId:12,revisionId:45,role:'embedding' as const,topK:20};
  const api=createCoreLibraryAPI({
    async get(){throw Error('unexpected get');},
    async post(path,body){
      assert.equal(path,'/v1/core/posts/7/similar');
      assert.deepEqual(body,{core_resource_id:12,core_revision_id:45,role:'embedding',top_k:20});
      return {origin_post_id:7,core_resource_id:12,core_revision_id:45,role:'embedding',complete:true,hits:[{post_id:8,distance:0.2}]};
    },
  });
  assert.deepEqual((await api.nativeSimilar!(ref,req)).hits,[{postId:'8',distance:0.2}]);
});
