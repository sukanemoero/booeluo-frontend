import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { parseConfigYaml } from '../../scripts/config-yaml.ts';
import { readLaunchConfig, resolveLaunch } from '../../scripts/launch.ts';
import { classifyGatewayRoute, bodyPolicy, isLocalRequest } from '../../scripts/gateway-policy.ts';
import { forbiddenPath } from '../../scripts/http-policy.ts';
import { createLiveSystemAPI } from '../../src/features/system/live.ts';
import { StatusController } from '../../src/features/system/status.ts';
import { AppError } from '../../src/core/errors.ts';
import { uploadTracks, processingTracks, safePreview } from '../../src/features/upload/progress.ts';
import { makeQueueItem } from '../../src/features/upload/queue-model.ts';
import { LiveUploadQueue } from '../../src/features/upload/live-queue.ts';
import type { UploadAPI, UploadReceipt } from '../../src/features/upload/contract.ts';
import { mapJob } from '../../src/features/jobs/live.ts';
import { mapTextSpaces, mapTextSet, createLiveTextSearch } from '../../src/features/search/live.ts';
import { mapEvidence } from '../../src/features/analysis/live.ts';
import type { HttpClient } from '../../src/infrastructure/http/client.ts';
const uuid = '11111111-1111-4111-8111-111111111111';
const asset = '22222222-2222-4222-8222-222222222222';
const config = { enabled: true, maxConcurrent: 1, maxFilesPerBatch: 10, maxQueueItems: 20, maxFileBytes: 16777216, allowedExtensions: ['.png'] };
const selection = { tags: '', source: '', analyze: true };
const file = new File(['synthetic'], 'fixture.png', { type: 'image/png' });
const item = () => makeQueueItem(file, selection, config, '1', false);
test('YAML baseline equals legacy JSON; reject duplicate keys, aliases and prototype keys', () => {
  const yaml = readFileSync(new URL('../../conf/frontend.yaml', import.meta.url), 'utf8');
  const json = JSON.parse(readFileSync(new URL('../../conf/frontend.json', import.meta.url), 'utf8'));
  assert.deepEqual({ ...JSON.parse(JSON.stringify(parseConfigYaml(yaml))), dataSource: { mode: 'offline' } }, json);
  for (const bad of ['a: 1\na: 2', 'a: &x 1\nb: *x', '__proto__: 1', 'a: !tag foo', 'a: |\n  text', 'a:\n\tb: 1', 'a: 1\n  b: 2']) assert.throws(() => parseConfigYaml(bad));
});
test('private YAML backend settings never enter public configuration; shell wins', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(),'booeluo-yaml-'));
  try {
    const source = readFileSync(new URL('../../conf/frontend.yaml', import.meta.url), 'utf8');
    writeFileSync(path.join(dir,'local.yaml'),source+'\nbackend:\n  url: http://127.0.0.1:46273\n  clientTokenFile: /private/sentinel-token-path\n');
    const {config, gatewayEnv} = readLaunchConfig(resolveLaunch({}, { BOOELUO_WEB_CONFIG_FILE: 'local.yaml' }),dir,{ BOOELUO_API_URL:'http://127.0.0.1:48000', BOOELUO_WEB_ADMIN_WRITES:'1' },true);
    assert.equal(config.dataSource.mode,'live'); assert.equal(gatewayEnv.BOOELUO_API_URL,'http://127.0.0.1:48000'); assert.equal(gatewayEnv.BOOELUO_API_CLIENT_TOKEN_FILE,'/private/sentinel-token-path'); assert.ok(!JSON.stringify(config).includes('sentinel')); assert.ok(!Object.hasOwn(config,'backend')); assert.equal(gatewayEnv.BOOELUO_WEB_ADMIN_WRITES,'1'); assert.ok(!JSON.stringify(config).includes('ADMIN_WRITES')); assert.throws(()=>readLaunchConfig(resolveLaunch({}, { BOOELUO_WEB_CONFIG_FILE: 'local.yaml' }),dir,{ BOOELUO_WEB_ADMIN_WRITES:'yes' }));
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
test('only narrow diagnostic routes are added and local config is denied', () => {
  assert.equal(classifyGatewayRoute('GET','/v1/system/ai')?.access,'client');
  assert.equal(classifyGatewayRoute('GET','/v1/system/messaging')?.access,'admin');
  assert.equal(classifyGatewayRoute('GET','/v1/frontend/diagnostics')?.access,'admin');
  assert.equal(classifyGatewayRoute('GET','/v1/system/providers')?.access,'admin');
  assert.equal(classifyGatewayRoute('POST','/v1/frontend/diagnostics'),null);
  assert.equal(isLocalRequest({host:'attacker:5173'},5173),false);
  assert.ok(forbiddenPath('/conf/frontend.local.yaml')); assert.ok(forbiddenPath('/.artifacts/runtime-config-test/runtime-config.json'));
  const route = classifyGatewayRoute('POST','/v1/uploads'); assert.ok(route);
  assert.equal(bodyPolicy(route,{'content-type':'image/png','content-length':'4','idempotency-key':'fixture'},'plan=p2-semantic-v3').ok,false);
});
const required = ['api','coordinator','outbox','worker-embedding','worker-ingestion','worker-metadata'];
function fixture(missing = '', scanner = 'ok', aiEnabled = false): HttpClient {
  return { async get(p) {
    if (p === '/health/live') return {status:'ok'};
    if (p === '/health/ready') return {status:'ready'};
    if (p === '/v1/booru/posts') return {instance_id:'test',posts:[]};
    if (p === '/v1/system/ai') return {enabled:aiEnabled,capabilities:[{capability:'vision',configured:aiEnabled,ready:aiEnabled,profile_id:'profile',model:'model',connection:'local',blocked_code:'ai_disabled'}],plans:[{version:'p2-semantic-v3',available:aiEnabled}]};
    if (p === '/v1/system/health') return {status:'ok',generated_at:'2026-12-08T01:00:00Z',roles:required.filter((r)=>r!==missing).map((role)=>({role,status:'ok',ready_instances:1,instances:[{stale:false,status:'ready',checks:role==='worker-ingestion'?[{name:'malware_scanner',status:scanner,code:scanner==='ok'?'ok':'scanner_unavailable'}]:[]}]}))};
    if (p === '/v1/frontend/diagnostics') return {backend_endpoint:'http://127.0.0.1:46273'};
    if (p === '/v1/system/messaging') return {backends:[]};
    throw new AppError('not_found','unknown');
  } };
}
test('healthy storage with AI disabled remains healthy; missing workers and scanner errors degrade',async()=>{
  let h = await createLiveSystemAPI(fixture()).readHealth(); assert.equal(h.state,'online'); assert.equal(h.services.find(s=>s.id==='ai')?.state,'disabled'); assert.equal(h.aiPlanAvailable,false);
  h = await createLiveSystemAPI(fixture('worker-metadata')).readHealth(); assert.equal(h.state,'degraded'); assert.equal(h.services.find(s=>s.id==='workers')?.reason,'required_roles_missing');
  h = await createLiveSystemAPI(fixture('','degraded')).readHealth(); assert.equal(h.services.find(s=>s.id==='scanner')?.reason,'scanner_unavailable');
  h = await createLiveSystemAPI(fixture('','ok',true)).readHealth(); assert.equal(h.aiPlanAvailable,true); assert.equal(h.services.find(s=>s.id==='workers')?.state,'degraded');
});
test('live startup and authorization do not pretend to be offline mode',async()=>{
  const c = new StatusController({readHealth:async()=>{throw new AppError('forbidden','no');}},100,'live'); assert.equal(c.getSnapshot().state,'unknown'); await c.check(); assert.equal(c.getSnapshot().state,'unknown'); assert.equal(c.getSnapshot().reason,'forbidden'); c.dispose();
});
test('transfer 100% is not acceptance or security; actual steps keep separate states',()=>{
  const v = {...item(),transfer:'transferring' as const,bytesSent:100,bytesTotal:100}; const tracks=uploadTracks(v);
  assert.equal(tracks[0]?.percent,100); assert.equal(tracks[1]?.state,'active'); assert.equal(tracks[2]?.state,'waiting'); assert.equal(tracks[3]?.state,'waiting'); assert.equal(safePreview(v),null);
  const steps=processingTracks({...v,steps:[{name:'vision',state:'running'},{name:'embed_image',state:'succeeded'}]}); assert.deepEqual(steps.map(t=>t.state),['active','done']);
});
test('preview requires observed security pass and stored status; path is constrained',()=>{
  const v = {...item(),security:'passed' as const,ingestion:'stored' as const,followState:'observed' as const,assetId:asset,previewAvailable:true};
  assert.equal(safePreview(v),`/v1/assets/${asset}/media/preview`); assert.equal(safePreview({...v,security:'rejected'}),null); assert.equal(safePreview({...v,ingestion:'running'}),null); assert.equal(safePreview({...v,followState:'unavailable'}),null); assert.equal(safePreview({...v,assetId:'https://remote/evil'}),null);
});
test('job map exposes independent backend progress and safe-preview availability',()=>{
  const j=mapJob({id:uuid,asset:{id:asset,revision:1},state:'running',plan_version:'p2-semantic-v3',last_event_seq:9,storage:{state:'stored',booru_instance:'test',post_id:42},dimensions:{security:{state:'passed',preview_available:true},ingestion:'stored',ai:'pending'},steps:[{name:'vision',state:'running',attempt:1}]});
  assert.equal(j.ingestionState,'stored'); assert.equal(j.previewAvailable,true); assert.equal(j.steps?.[0]?.state,'running'); assert.equal(j.post?.postId,'42');
});
test('accepted job snapshot drives queue, not a simulated timer or another submission',async()=>{
  const receipt: UploadReceipt={idempotencyKey:'fixture',jobId:uuid,assetId:asset,revision:1,plan:'p1-storage-v2',state:'queued',storageState:null,externalTransfer:null}; let submits=0;
  const api: UploadAPI={submit:async()=>{submits++;return receipt;},lookupReceipt:async()=>null,listReceipts:async()=>({items:[],total:null,nextCursor:null})};
  const q=new LiveUploadQueue(config,api,async()=>({id:uuid,assetId:asset,plan:'p1-storage-v2',state:'succeeded',cursor:'2',post:{instanceId:'test',postId:'42'},storageState:'stored',securityState:'passed',aiState:'disabled',previewAvailable:true,steps:[{name:'ingest',state:'succeeded'}]}));
  try { q.add([file],{...selection,analyze:false}); q.confirm(q.getSnapshot().items.filter(i=>i.transfer==='awaiting_confirmation').map(i=>i.id), {...selection,analyze:false}, null, false); for(let i=0;i<25 && q.getSnapshot().items[0]?.jobState!=='succeeded';i++) await new Promise(r=>setTimeout(r,10)); const row=q.getSnapshot().items[0]; assert.ok(row); assert.equal(row.ingestion,'stored'); assert.equal(row.security,'passed'); assert.equal(safePreview(row),`/v1/assets/${asset}/media/preview`); assert.equal(submits,1); }
  finally { q.dispose(); }
});
test('search catalog excludes non-text profiles; external approval gates explicit query',async()=>{
  const catalog={spaces:[{id:'s',metric:'cosine',dimension:3,members:[{profile_id:'q',role:'query',input_scopes:['text']},{profile_id:'d',role:'document',input_scopes:['full']}]}]};
  assert.deepEqual(mapTextSpaces(catalog)[0]?.profiles,['q']); let posts=0;
  const api=createLiveTextSearch({get:async path=>path==='/v1/system/ai'?{enabled:true,search:{}}:catalog,post:async()=>{posts++;return {candidate_set:{id:uuid,candidates:[],ranking:[],hidden_candidates:0}};}});
  await assert.rejects(api.search('s','q','text',10,false)); assert.equal(posts,0); assert.equal((await api.search('s','q','text',10,true)).id,uuid); assert.equal(posts,1); assert.equal(mapTextSet({id:uuid,candidates:[]}).items.length,0);
});
test('analysis evidence is revision-bound, raw scores stay raw',()=>{
  const raw={observations:[{id:uuid,asset_id:asset,revision:2,kind:'tag',source_kind:'model',source_ref:'profile',value:{tag:'example'},raw_score:0.8,score_kind:'raw',lifecycle:'active'}]};
  assert.equal(mapEvidence(raw,asset,2)[0]?.score,0.8); assert.throws(()=>mapEvidence(raw,asset,3));
});
