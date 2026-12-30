import { array, bool, integer, invalidResponse, record, string, uuid, type JsonClient } from '../../infrastructure/http/client.ts';
import { safeError, AppError } from '../../core/errors.ts';
import { relationshipScore,relationshipDisplayScore } from '../../core/relationship-score.ts';
import type { RequestContext } from '../../core/contracts.ts';
import { createLiveJobsAPI,mapJob } from '../jobs/index.ts';
import type { CoreRegistryAPI } from '../core-registry/index.ts';

const optional = (v: unknown) => v == null ? null : string(v);
function action(v: unknown) {
  const a=record(v);
  return {supported:bool(a.supported),allowed:bool(a.allowed),reason:optional(a.reason),affected:array(a.affected_steps??[]).map(string)};
}
export type StageAction = ReturnType<typeof action>;
function execution(v: unknown) {
  if(v==null)return null;
  const e=record(v);
  return {jobId:uuid(e.job_id),stepId:uuid(e.step_id),state:string(e.state),jobState:string(e.job_state),
    profile:optional(e.profile_id),attempt:integer(e.attempt),maxAttempts:integer(e.max_attempts),errorCode:optional(e.error_code),updatedAt:string(e.updated_at),dueAt:optional(e.due_at)};
}
export function mapProcessing(v: unknown) {
  const r=record(v);
  return {assetId:uuid(r.asset_id),revision:integer(r.asset_revision),generation:integer(r.generation),storage:string(r.storage_state),busy:bool(r.busy),blocked:optional(r.blocked_reason),
    ...(r.core_profile_apply===true?{coreProfileApply:true as const,coreProfileTargets:array(r.core_profile_targets??[]).map(string),coreProfileReason:optional(r.core_profile_reason)}:{}),
    stages:array(r.stages).map(v=>{const s=record(v);return {capability:string(s.capability),latest:execution(s.latest_execution),result:string(s.result_state),resultProfile:optional(s.result_profile_id),retry:action(s.retry),reprocess:action(s.reprocess)};})};
}
export type Processing = ReturnType<typeof mapProcessing>;
export type ProcessingStage = Processing['stages'][number];
export function mapRelationships(v: unknown) {
  const r=record(v);
  return {assetId:uuid(r.asset_id),revision:integer(r.asset_revision),state:string(r.analysis_state),next:optional(r.next_cursor),
    items:array(r.relationships??[]).map(v=>{const e=record(v);return {id:uuid(e.id),relation:string(e.relation),direction:string(e.direction),verdict:string(e.verdict),algorithm:string(e.algorithm),assetId:uuid(e.related_asset_id),revision:integer(e.related_asset_revision),score:relationshipScore(string(e.algorithm),e.evidence)};})};
}
export type CoreProfileSelection = Readonly<{resourceId:number;revisionId:number;name:string}>;
export type RecoveryIntent = Readonly<{assetId:string;revision:number;generation:number;capability:string;mode:'retry'|'reprocess';jobId?:string;stepId?:string;key:string;coreProfile?:CoreProfileSelection}>;
function sameIntent(a:RecoveryIntent,b:RecoveryIntent){
  return a.assetId===b.assetId&&a.revision===b.revision&&a.generation===b.generation&&a.capability===b.capability&&
    a.mode===b.mode&&a.jobId===b.jobId&&a.stepId===b.stepId&&a.key===b.key&&
    a.coreProfile?.resourceId===b.coreProfile?.resourceId&&a.coreProfile?.revisionId===b.coreProfile?.revisionId;
}
export function createRecoveryAPI(http: JsonClient,registry:Pick<CoreRegistryAPI,'listResources'|'resolveActive'|'getPersonalAnalysisProfile'>|null=null) {
  // Retain uncertain requests across viewer mounts, in memory only.
  const uncertain=new Map<string,RecoveryIntent>();
  const active=new Set<string>();
  const jobs=createLiveJobsAPI(http);
  let sessionEpoch=0;
  async function verifyCoreProfile(profile:CoreProfileSelection,context?:RequestContext){
    if(!registry)throw new AppError('unsupported','尚未取得 Core Profile Registry。');
    if(!Number.isSafeInteger(profile.resourceId)||profile.resourceId<1||!Number.isSafeInteger(profile.revisionId)||profile.revisionId<1)
      throw new AppError('validation','Profile 或 Revision 識別碼無效。');
    const resolved=await registry.resolveActive(profile.resourceId,context);
    if(resolved.kind!=='profile'||resolved.resourceId!==profile.resourceId||resolved.revisionId!==profile.revisionId)
      throw new AppError('conflict','Profile 的啟用版本已變更，請重新選擇。');
    return profile;
  }
  return {
    job:jobs.getJob,
    clearSession(){sessionEpoch++;uncertain.clear();active.clear();},
    async coreProfiles(after?:string,context?:RequestContext){
      if(!registry)throw new AppError('unsupported','尚未取得 Core Profile Registry。');
      const page=await registry.listResources({kind:'profile',state:'active',workflow_contract:'analysis',...(after?{after}:{})},context);
      const items=page.items.flatMap(p=>p.kind==='profile'&&!p.paused&&p.workflowContract!=='search'&&p.state==='active'&&p.id>0&&p.activeRevisionId!==null&&p.activeRevisionId>0?
        [Object.freeze({resourceId:p.id,revisionId:p.activeRevisionId,name:p.name})]:[]);
      return {items,next:page.next};
    },
    verifyCoreProfile,
    async personalAnalysisProfile(context?:RequestContext){
      if(!registry?.getPersonalAnalysisProfile)return null;
      const epoch=sessionEpoch;
      const value=await registry.getPersonalAnalysisProfile(context);
      if(epoch!==sessionEpoch)throw new AppError('canceled','工作階段已變更。');
      return value;
    },
    async processing(id:string,context?:RequestContext){const d=mapProcessing(await http.get('/v1/assets/'+uuid(id)+'/processing',undefined,context));if(d.assetId!==id)return invalidResponse();return d;},
    async relationships(id:string,after?:string,context?:RequestContext){
      const d=mapRelationships(await http.get('/v1/assets/'+uuid(id)+'/relationships',{limit:30,after},context));
      if(d.assetId!==id)return invalidResponse();
      const metrics=new Map<string,string>();
      // Legacy relationship evidence identifies a space by its algorithm.
      // Read the existing catalog only if this page needs its metric.
      if(d.items.some(e=>e.score?.kind==='distance'&&e.score.metric===null)){
        try{
          const catalog=record(await http.get('/v1/search/spaces',undefined,context));
          for(const value of array(catalog.spaces)){
            const s=record(value),metric=string(s.metric);
            if(['cosine','l2','inner_product'].includes(metric))metrics.set(string(s.id),metric);
          }
        }catch(err){
          if(context?.signal?.aborted)throw err;
          // Optional catalog unavailable: keep unclassified raw distances,
          // not an invented cutoff. Fingerprints remain unaffected.
          metrics.clear();
        }
      }
      return {...d,items:d.items.map(e=>({...e,score:relationshipDisplayScore(e.score,metrics)}))};
    },
    async history(id:string,revision:number,cursor?:string,context?:RequestContext){const r=record(await http.get('/v1/jobs',{asset_id:uuid(id),revision,limit:20,cursor},context));const items=array(r.items).map(mapJob);if(items.some(j=>j.assetId!==id||j.revision!==revision))return invalidResponse();return {items,next:optional(r.next_cursor)};},
    pending(id:string){return uncertain.get(id)??null;},
    async submit(intent:RecoveryIntent,context?:RequestContext){
      const previous=uncertain.get(intent.assetId);
      if(active.has(intent.assetId)||previous&&!sameIntent(previous,intent))throw new AppError('conflict','此資產有待查證的受理請求。');
      const frozen=previous??Object.freeze({...intent,...(intent.coreProfile?{coreProfile:Object.freeze({...intent.coreProfile})}:{})});
      const epoch=sessionEpoch;
      active.add(intent.assetId);
      let sent=!!previous;
      try{
        if(frozen.coreProfile){
          if(frozen.mode!=='reprocess')throw new AppError('validation','修復工作不可換用其他 Profile。');
          // A new operation confirms use and the exact active revision. A
          // replay must retain the old intent, even after activation changes.
          if(!previous)await verifyCoreProfile(frozen.coreProfile,context);
        }
        if(epoch!==sessionEpoch)throw new AppError('canceled','工作階段已變更。');
        context?.signal?.throwIfAborted();
        const path=frozen.mode==='retry'?'/v1/jobs/'+uuid(frozen.jobId)+'/steps/'+uuid(frozen.stepId)+'/retry':'/v1/assets/'+uuid(frozen.assetId)+(frozen.coreProfile?'/profile-apply':'/reprocess');
        const body=frozen.mode==='retry'?undefined:{capability:frozen.capability,expected_asset_revision:frozen.revision,expected_generation:frozen.generation,
          ...(frozen.coreProfile?{core_resource_id:frozen.coreProfile.resourceId,core_revision_id:frozen.coreProfile.revisionId}:{})};
        uncertain.set(frozen.assetId,frozen);sent=true;
        const raw=await http.post(path,body,context,{idempotencyKey:frozen.key});
        if(epoch!==sessionEpoch)throw new AppError('canceled','工作階段已變更。');
        let job;try{job=mapJob(raw);if(job.assetId!==frozen.assetId||job.revision!==frozen.revision||
          (frozen.coreProfile&&job.plan!=='p2-reprocess-'+frozen.capability.replaceAll('_','-')+'-v1'))return invalidResponse();}catch{throw new AppError('acceptance_unknown','受理回應尚未確認。');}
        uncertain.delete(frozen.assetId);return job;
      }catch(e){const error=safeError(e);if(epoch===sessionEpoch&&(!sent||!['acceptance_unknown','offline','unavailable','timeout','unknown','canceled'].includes(error.code)))uncertain.delete(frozen.assetId);throw error;}
      finally{if(epoch===sessionEpoch)active.delete(frozen.assetId);}
    },
  };
}
export type RecoveryAPI = ReturnType<typeof createRecoveryAPI>;
