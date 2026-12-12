import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { AppError } from '../../src/core/errors.ts';
import type { WritableJsonClient } from '../../src/infrastructure/http/client.ts';
import { bodyPolicy, classifyGatewayRoute } from '../../scripts/gateway-policy.ts';
import { createLocalGateway } from '../../scripts/gateway.ts';
import { createLiveAnalysisRead } from '../../src/features/analysis/live.ts';
import { mapAIOverview, mapIncident, mapProposal, mapProviderUsage, mapStorageOverview, mapVectorCatalog, mapWorkerOverview, mapWritebackStatus } from '../../src/features/system/operations-model.ts';
import { createLiveOperationsAPI } from '../../src/features/system/operations.ts';

const asset='11111111-1111-4111-8111-111111111111', id='22222222-2222-4222-8222-222222222222';
const date='2026-12-08T15:00:00Z';
const status={enabled:true,revision:4,updated_at:date,effective_state:'blocked',sending_allowed:false,requires_verified_cas:true,requests_by_state:{queued:3},proposals_by_state:{approved:2},capability:{verified:false,guard_version:1,detail:'private sentinel'}};
const rawProposal={id,asset_id:asset,asset_revision:2,asset_generation:3,post_id:42,booru_instance:'test',domain:'semantic',op:'add',tag:'blue_eyes',state:'proposed',expected_tags:['cat'],policy_version:'policy-v1',updated_at:date};
const rawIncident={id,booru_instance:'test',post_id:42,kind:'unexpected_removal',state:'open',tags:['cat'],created_at:date};
function client(overrides:Partial<WritableJsonClient>):WritableJsonClient {
  const unexpected=async()=>assert.fail('unexpected call');
  return {get:unexpected,post:unexpected,patch:unexpected,delete:unexpected,...overrides};
}
test('operations projections keep exact decimal strings, unknown values and no raw provider config',()=>{
  const totals={requests:10,actual_usd:'0.00000123456789',estimated_usd:'0.001',unknown_cost_requests:3};
  const v=mapProviderUsage({window:'24h',totals,profiles:[{id:'profile',model:'vendor/model',config:{secret:'private sentinel'},usage:totals}]},'24h');
  assert.equal(v.totals.actual,'0.00000123456789');assert.equal(v.totals.unknownCost,3);assert.equal(v.totals.notSent,null);assert.ok(!JSON.stringify(v).includes('private sentinel'));
  assert.throws(()=>mapProviderUsage({window:'7d',totals,profiles:[]},'24h'));
  const base={enabled:true,plans:[],capabilities:[]};assert.equal(mapAIOverview(base).budgets,null);
  assert.equal(mapAIOverview({...base,budget:[{account:'a',remaining_usd:'-0.01'}]}).budgets?.[0]?.remaining,'-0.01');
  assert.equal(mapVectorCatalog({spaces:[{id:'s',dimension:3,metric:'cosine',members:[{profile_id:'p',role:'both',input_scopes:['text','full']}]}]}).spaces[0]?.members[0]?.role,'both');
});
test('storage, worker and writeback projections distinguish missing and known state',()=>{
  const storage=mapStorageOverview({integrity:{quarantined:0},staging:{enabled:true,used_bytes:20},artifacts:{filesystem:null},storage_states:{stored:5}});
  assert.equal(storage.integrity.quarantined,0);assert.equal(storage.integrity.orphaned,null);assert.equal(storage.staging.quota,null);assert.equal(storage.artifacts.filesystem,null);
  const workers=mapWorkerOverview({workers:[{instance_id:id,status:'stopped',active_steps:2,stale:false,checks:[]}],unattributed_leases:[{}]});assert.equal(workers.workers[0]?.active,2);assert.equal(workers.unattributed,1);
  const wb=mapWritebackStatus(status);assert.equal(wb.enabled,true);assert.equal(wb.sendingAllowed,false);assert.equal(wb.guard?.verified,false);assert.ok(!JSON.stringify(wb).includes('private sentinel'));
  assert.equal(mapProposal(rawProposal).expectedChange,null);
});
test('new routes constrain access, methods, query parameters and request size',()=>{
  assert.equal(classifyGatewayRoute('GET','/v1/system/storage')?.access,'admin');
  const usage=classifyGatewayRoute('GET','/v1/system/providers');assert.ok(usage);
  assert.equal(bodyPolicy(usage,{},'window=7d').ok,true);assert.equal(bodyPolicy(usage,{},'window=7d&window=24h').ok,false);assert.equal(bodyPolicy(usage,{},'window=99d').ok,false);
  const decision=classifyGatewayRoute('POST',`/v1/writeback/proposals/${id}/reject`);assert.ok(decision);assert.equal(decision.access,'admin');
  assert.equal(bodyPolicy(decision,{'content-length':'2049','content-type':'application/json'},'').ok,false);
  assert.equal(bodyPolicy(decision,{'content-length':'2','content-type':'application/json'},'admin=1').ok,false);
  assert.equal(classifyGatewayRoute('DELETE',`/v1/assets/${asset}/transfer-approval`)?.access,'client');
  for(const path of ['/v1/writeback/run','/v1/writeback/reconcile','/v1/lifecycle/scan']) assert.equal(classifyGatewayRoute('POST',path)?.access,'admin');
  assert.equal(classifyGatewayRoute('DELETE','/v1/booru/posts/1')?.operation,'post-soft-delete');
  assert.equal(classifyGatewayRoute('POST','/v1/admin/transfer-approvals'),null);
});
test('writeback requires confirmation and opt-in, rechecks revision, and never retries ambiguous PATCH',async()=>{
  let permitted=false,mutations=0;
  const api=createLiveOperationsAPI(client({async get(p){return p==='/v1/frontend/diagnostics'?{admin_writes_enabled:permitted}:status;},async patch(p,b){mutations++;assert.equal(p,'/v1/writeback/settings');assert.deepEqual(b,{enabled:false});throw new AppError('acceptance_unknown','ambiguous');}}));
  await assert.rejects(api.setWriteback(4,false,false),{code:'validation'});
  await assert.rejects(api.setWriteback(4,false,true),{code:'forbidden'});
  permitted=true;await assert.rejects(api.setWriteback(3,false,true),{code:'conflict'});assert.equal(mutations,0);
  await assert.rejects(api.setWriteback(4,false,true),{code:'acceptance_unknown'});assert.equal(mutations,1);
});
test('proposal and incident decisions re-read intent and require a manual incident note',async()=>{
  let mutations=0;let stale=true;
  const api=createLiveOperationsAPI(client({async get(p){if(p==='/v1/frontend/diagnostics')return {admin_writes_enabled:true};if(p==='/v1/writeback/incidents')return {items:[rawIncident]};return {...rawProposal,tag:stale?'different':'blue_eyes'};},async post(p,b){mutations++;if(p.endsWith('/reject'))return {...rawProposal,state:'rejected'};assert.equal(p,`/v1/writeback/incidents/${id}/resolve`);assert.deepEqual(b,{note:'checked'});return {...rawIncident,state:'resolved'};}}));
  const proposal=mapProposal(rawProposal),incident=mapIncident(rawIncident);
  await assert.rejects(api.decideProposal(proposal,'reject','',true),{code:'conflict'});
  await assert.rejects(api.resolveIncident(incident,'',true),{code:'validation'});assert.equal(mutations,0);
  stale=false;await api.decideProposal(proposal,'reject','',true);await api.resolveIncident(incident,'checked',true);assert.equal(mutations,2);
});
test('asset approval changes use client scope, confirm current state and do not trigger refresh',async()=>{
  let active=false;const calls:string[]=[];
  const rawAsset={id:asset,current_revision:1,generation:1,lifecycle:'active',revisions:[{revision:1,lifecycle:'active',storage:{state:'stored'}}]};
  const api=createLiveAnalysisRead(client({async get(p){return p.endsWith('/transfer-approval')?{asset_id:asset,scope:'external_model',active}:rawAsset;},async post(p,b){calls.push(p);assert.deepEqual(b,{note:'fixture'});active=true;return {asset_id:asset,scope:'external_model',active};},async delete(p){calls.push(p);active=false;return {asset_id:asset,scope:'external_model',active};}}));
  await assert.rejects(api.setTransferApproval(asset,1,false,true,'fixture',false),{code:'validation'});
  await assert.rejects(api.setTransferApproval(asset,2,false,true,'fixture',true),{code:'conflict'});
  assert.equal(calls.length,0);assert.equal(await api.setTransferApproval(asset,1,false,true,'fixture',true),true);
  await assert.rejects(api.setTransferApproval(asset,1,false,true,'fixture',true),{code:'conflict'});
  assert.equal(await api.setTransferApproval(asset,1,true,false,'',true),false);assert.deepEqual(calls,Array(2).fill(`/v1/assets/${asset}/transfer-approval`));
});
async function listen(server:Server):Promise<number>{await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});return (server.address() as AddressInfo).port;}
async function close(server:Server):Promise<void>{if(server.listening){server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}}
test('actual local gateway defaults to read-only admin and enforces same-origin opt-in',async()=>{
  const dir=mkdtempSync(path.join(tmpdir(),'booeluo-gateway-test-'));const root=path.join(dir,'repo');mkdirSync(root);
  const clientFile=path.join(dir,'client'),adminFile=path.join(dir,'admin');writeFileSync(clientFile,'fixture-client');writeFileSync(adminFile,'fixture-admin');
  const calls:{method:string|undefined;auth:string|undefined;url:string|undefined}[]=[];
  const upstream=createServer((req,res)=>{calls.push({method:req.method,auth:req.headers.authorization,url:req.url});req.resume();req.on('end',()=>{res.writeHead(200,{'Content-Type':'application/json'});res.end('{}');});});
  const front=createServer();
  try{
    const upstreamPort=await listen(upstream),port=await listen(front),origin=`http://127.0.0.1:${port}`;
    const env={BOOELUO_API_URL:`http://127.0.0.1:${upstreamPort}`,BOOELUO_API_CLIENT_TOKEN_FILE:clientFile,BOOELUO_API_ADMIN_TOKEN_FILE:adminFile};
    let gateway=createLocalGateway(port,root,env);front.on('request',(req,res)=>{if(!gateway(req,res)){res.writeHead(404);res.end();}});
    const patch=(site:string)=>fetch(origin+'/v1/writeback/settings',{method:'PATCH',headers:{Origin:site,'Content-Type':'application/json'},body:'{"enabled":false}'});
    assert.equal((await patch(origin)).status,403);assert.equal(calls.length,0);
    const diag=await (await fetch(origin+'/v1/frontend/diagnostics')).json() as {admin_writes_enabled:boolean};assert.equal(diag.admin_writes_enabled,false);
    gateway=createLocalGateway(port,root,{...env,BOOELUO_WEB_ADMIN_WRITES:'1'});
    assert.equal((await patch('http://127.0.0.1:1')).status,403);assert.equal(calls.length,0);
    assert.equal((await patch(origin)).status,200);assert.equal(calls[0]?.auth,'Bearer fixture-admin');
    const response=await fetch(`${origin}/v1/assets/${asset}/transfer-approval`,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'});assert.equal(response.status,200);assert.equal(calls[1]?.auth,'Bearer fixture-client');
    gateway=createLocalGateway(port,root,{BOOELUO_API_URL:env.BOOELUO_API_URL,BOOELUO_API_CLIENT_TOKEN_FILE:clientFile,BOOELUO_WEB_ADMIN_WRITES:'1'});assert.equal((await patch(origin)).status,403);assert.equal(calls.length,2);
  }finally{await close(front);await close(upstream);rmSync(dir,{recursive:true,force:true});}
});
