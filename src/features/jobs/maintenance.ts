import type { RequestContext,MutationOutcome } from '../../core/contracts.ts';
import { AppError,safeError } from '../../core/errors.ts';
import { type JsonClient,uuid,invalidResponse } from '../../infrastructure/http/client.ts';
import { requireAdminWrite } from '../../infrastructure/http/admin-write.ts';
import type { Job } from './contract.ts';
import { createLiveJobsAPI,mapJob } from './live.ts';
export const canRefreshMetadata=(j:Job)=>['p1-storage-v1','p1-storage-v2'].includes(j.plan)&&j.storageState==='stored';
export const canReconcileStorage=(j:Job)=>['p1-storage-v1','p1-storage-v2'].includes(j.plan)&&['uncertain','unresolved','verification_pending'].includes(j.storageState??'')&&!['canceled','cancel_requested','superseded'].includes(j.state)&&j.steps?.some(s=>s.name==='ingestion'&&['failed','canceled'].includes(s.state))===true;
export interface JobMaintenanceAPI {
  refreshMetadata(job:Job,key:string,context?:RequestContext):Promise<MutationOutcome<Job>>;
  reconcileStorage(job:Job,acknowledged:boolean,context?:RequestContext):Promise<MutationOutcome<Job>>;
}
export function createJobMaintenanceAPI(http:JsonClient):JobMaintenanceAPI {
  const jobs=createLiveJobsAPI(http);
  async function current(job:Job,check:(j:Job)=>boolean,ctx?:RequestContext) {
    const fresh=await jobs.getJob(job.id,ctx);
    if(fresh.cursor!==job.cursor||fresh.assetId!==job.assetId||fresh.revision!==job.revision||!check(fresh))throw new AppError('conflict','任務狀態已變更；先重新讀取。');
    return fresh;
  }
  async function submit(id:string,action:()=>Promise<Job>):Promise<MutationOutcome<Job>> {
    try{return {kind:'confirmed',value:await action()};}
    catch(e){if(['acceptance_unknown','unavailable','timeout','offline','canceled','unknown'].includes(safeError(e).code))return {kind:'ambiguous',intentId:id,reconciliationRequired:true};throw e;}
  }
  return {
    async refreshMetadata(job,key,ctx){
      if(!/^[A-Za-z0-9._-]{1,128}$/.test(key))throw new AppError('validation','無效的請求識別碼。');
      const fresh=await current(job,canRefreshMetadata,ctx);
      return submit(fresh.id,async()=>{const out=mapJob(await http.post('/v1/jobs/'+uuid(fresh.id)+'/metadata/refresh',undefined,ctx,{idempotencyKey:key}));if(out.assetId!==fresh.assetId||out.revision!==fresh.revision||out.plan!=='p1-metadata-refresh-v1')return invalidResponse();return out;});
    },
    async reconcileStorage(job,acknowledged,ctx){
      if(!acknowledged)throw new AppError('validation','須確認可能重複入庫的風險。');
      await requireAdminWrite(http,ctx);
      const fresh=await current(job,canReconcileStorage,ctx);
      return submit(fresh.id,async()=>{const out=mapJob(await http.post('/v1/jobs/'+uuid(fresh.id)+'/storage/reconcile',{acknowledge_duplicate_risk:true},ctx));if(out.id!==fresh.id)return invalidResponse();return out;});
    }
  };
}
