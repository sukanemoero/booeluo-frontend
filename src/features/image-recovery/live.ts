import { array, bool, integer, invalidResponse, record, string, uuid, type JsonClient } from '../../infrastructure/http/client.ts';
import { safeError, AppError } from '../../core/errors.ts';
import { relationshipScore,relationshipDisplayScore } from '../../core/relationship-score.ts';
import type { RequestContext } from '../../core/contracts.ts';
import { createLiveJobsAPI,mapJob } from '../jobs/index.ts';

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
    stages:array(r.stages).map(v=>{const s=record(v);return {capability:string(s.capability),latest:execution(s.latest_execution),result:string(s.result_state),resultProfile:optional(s.result_profile_id),retry:action(s.retry),reprocess:action(s.reprocess)};})};
}
export type Processing = ReturnType<typeof mapProcessing>;
export type ProcessingStage = Processing['stages'][number];
export function mapRelationships(v: unknown) {
  const r=record(v);
  return {assetId:uuid(r.asset_id),revision:integer(r.asset_revision),state:string(r.analysis_state),next:optional(r.next_cursor),
    items:array(r.relationships??[]).map(v=>{const e=record(v);return {id:uuid(e.id),relation:string(e.relation),direction:string(e.direction),verdict:string(e.verdict),algorithm:string(e.algorithm),assetId:uuid(e.related_asset_id),revision:integer(e.related_asset_revision),score:relationshipScore(string(e.algorithm),e.evidence)};})};
}
export type RecoveryIntent = Readonly<{assetId:string;revision:number;generation:number;capability:string;mode:'retry'|'reprocess';jobId?:string;stepId?:string;key:string}>;
export function createRecoveryAPI(http: JsonClient) {
  // Retain uncertain requests across viewer mounts, in memory only.
  const uncertain=new Map<string,RecoveryIntent>();
  const active=new Set<string>();
  const jobs=createLiveJobsAPI(http);
  return {
    job:jobs.getJob,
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
    async submit(intent:RecoveryIntent){
      const previous=uncertain.get(intent.assetId);
      if(active.has(intent.assetId)||previous&&previous.key!==intent.key)throw new AppError('conflict','此資產有待查證的受理請求。');
      uncertain.set(intent.assetId,intent);active.add(intent.assetId);
      try{
        const path=intent.mode==='retry'?'/v1/jobs/'+uuid(intent.jobId)+'/steps/'+uuid(intent.stepId)+'/retry':'/v1/assets/'+uuid(intent.assetId)+'/reprocess';
        const body=intent.mode==='retry'?undefined:{capability:intent.capability,expected_asset_revision:intent.revision,expected_generation:intent.generation};
        const raw=await http.post(path,body,undefined,{idempotencyKey:intent.key});
        let job;try{job=mapJob(raw);if(job.assetId!==intent.assetId||job.revision!==intent.revision)return invalidResponse();}catch{throw new AppError('acceptance_unknown','受理回應尚未確認。');}
        uncertain.delete(intent.assetId);return job;
      }catch(e){const error=safeError(e);if(!['acceptance_unknown','offline','unavailable','timeout','unknown','canceled'].includes(error.code))uncertain.delete(intent.assetId);throw error;}
      finally{active.delete(intent.assetId);}
    },
  };
}
export type RecoveryAPI = ReturnType<typeof createRecoveryAPI>;
