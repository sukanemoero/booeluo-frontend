import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiveCoreRegistryAPI,mapPersonalAnalysisProfile } from '../../src/features/core-registry/index.ts';
import { createRecoveryAPI } from '../../src/features/image-recovery/index.ts';

const ready={generation:1,state:'ready',profile:{resource_id:7,revision_id:9,name:'Personal'}};
const selection={resourceId:7,revisionId:9,name:'Personal'};
test('personal preference is pinned, strict, and never exposes metadata from stale selections',()=>{
  assert.deepEqual(mapPersonalAnalysisProfile(ready),{generation:1,state:'ready',profile:selection});
  for(const state of ['unset','stale','unavailable']){
    assert.deepEqual(mapPersonalAnalysisProfile({generation:2,state,profile:null}),{generation:2,state,profile:null});
    assert.throws(()=>mapPersonalAnalysisProfile({...ready,state}));
  }
  assert.throws(()=>mapPersonalAnalysisProfile({...ready,generation:-1}));
  assert.throws(()=>mapPersonalAnalysisProfile({...ready,profile:{...ready.profile,revision_id:0}}));
});
test('personal preference mutation freezes exact IDs and generation and verifies returned state',async()=>{
  let body:unknown;
  let response:unknown=ready;
  const api=createLiveCoreRegistryAPI({
    async get(path){assert.equal(path,'/core/v1/me/analysis-profile');return response;},
    async post(path,input){assert.equal(path,'/core/v1/me/analysis-profile');body=input;return response;},
    async patch(){throw new Error('unexpected patch');},
    async delete(){throw new Error('unexpected delete');}
  });
  assert.equal((await api.getPersonalAnalysisProfile!()).state,'ready');
  assert.equal((await api.setPersonalAnalysisProfile!(0,selection)).state,'ready');
  assert.deepEqual(body,{generation:0,resource_id:7,revision_id:9});
  response={...ready,profile:{...ready.profile,revision_id:10}};
  await assert.rejects(api.setPersonalAnalysisProfile!(1,selection));
  response={generation:2,state:'unset',profile:null};
  assert.equal((await api.setPersonalAnalysisProfile!(1,null)).state,'unset');
  assert.deepEqual(body,{generation:1,resource_id:null,revision_id:null});
});
test('recovery reads personal selection separately; no request is admitted by reading it',async()=>{
  let calls=0,posts=0;
  const api=createRecoveryAPI({async get(){return{};},async post(){posts++;return{};}},{
    async listResources(){return{items:[],next:null};},
    async resolveActive(){throw new Error('no implicit resolution');},
    async getPersonalAnalysisProfile(){calls++;return mapPersonalAnalysisProfile(ready);}
  });
  assert.equal((await api.personalAnalysisProfile())?.state,'ready');
  assert.equal(calls,1);assert.equal(posts,0);
});
