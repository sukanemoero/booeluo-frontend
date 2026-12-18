import type { RequestContext,MutationOutcome } from '../../core/contracts.ts';
import { AppError,safeError } from '../../core/errors.ts';
import { uuid,invalidResponse,type JsonClient } from '../../infrastructure/http/client.ts';
import { requireAdminWrite } from '../../infrastructure/http/admin-write.ts';
import { mapWritebackStatus,type WritebackStatus } from './operations-model.ts';
import { mapLifecycle,mapAssetLifecycle,mapScan,mapWritebackPlan,mapWritebackRun,mapWritebackReconcile,type LifecycleOverview,type AssetLifecycle,type ScanReport,type WritebackPlan,type WritebackRun,type WritebackReconcile } from './maintenance-model.ts';
export interface OperationsMaintenanceAPI {
  readLifecycle(ctx?:RequestContext):Promise<LifecycleOverview>;
  readAssetLifecycle(id:string,ctx?:RequestContext):Promise<AssetLifecycle>;
  scan(ctx?:RequestContext):Promise<MutationOutcome<ScanReport>>;
  plan(asset:AssetLifecycle,policy:WritebackStatus,ctx?:RequestContext):Promise<MutationOutcome<WritebackPlan>>;
  run(limit:number,policy:WritebackStatus,ctx?:RequestContext):Promise<MutationOutcome<WritebackRun>>;
  reconcile(limit:number,policy:WritebackStatus,ctx?:RequestContext):Promise<MutationOutcome<WritebackReconcile>>;
}
function checkLimit(limit:number){if(!Number.isSafeInteger(limit)||limit<1||limit>50)throw new AppError('validation','單次處理數量須介於 1 至 50。');}
export function createOperationsMaintenanceAPI(http:JsonClient):OperationsMaintenanceAPI {
  const readLifecycle=async(ctx?:RequestContext)=>mapLifecycle(await http.get('/v1/lifecycle/status',undefined,ctx));
  const readAssetLifecycle=async(id:string,ctx?:RequestContext)=>{const safe=uuid(id),a=mapAssetLifecycle(await http.get('/v1/assets/'+safe+'/lifecycle',undefined,ctx));if(a.id!==safe)return invalidResponse();return a;};
  async function mutation<T>(intent:string,action:()=>Promise<T>):Promise<MutationOutcome<T>> {
    try{return {kind:'confirmed',value:await action()};}catch(e){if(['acceptance_unknown','unavailable','timeout','offline','canceled','unknown'].includes(safeError(e).code))return {kind:'ambiguous',intentId:intent,reconciliationRequired:true};throw e;}
  }
  async function policyCurrent(expected:WritebackStatus,send:boolean,ctx?:RequestContext) {
    await requireAdminWrite(http,ctx);
    const current=mapWritebackStatus(await http.get('/v1/writeback/status',undefined,ctx));
    if(current.revision!==expected.revision||current.enabled!==expected.enabled||current.mode!==expected.mode||current.policyVersion!==expected.policyVersion)throw new AppError('conflict','回寫政策已變更，請重新讀取。');
    if(send&&!current.sendingAllowed)throw new AppError('forbidden','後端目前不允許回寫送出。');
  }
  return {
    readLifecycle,readAssetLifecycle,
    async scan(ctx){await requireAdminWrite(http,ctx);await readLifecycle(ctx);return mutation('watchdog',async()=>mapScan(await http.post('/v1/lifecycle/scan',undefined,ctx)));},
    async plan(asset,policy,ctx){
      await policyCurrent(policy,false,ctx);const a=await readAssetLifecycle(asset.id,ctx);
      if(a.revision!==asset.revision||a.generation!==asset.generation||a.status!==asset.status||a.lifecycle!==asset.lifecycle||a.quarantined!==asset.quarantined||a.openIntent?.id!==asset.openIntent?.id||a.quarantined||a.openIntent)throw new AppError('conflict','資產狀態或刪除意圖已變更，請重新讀取。');
      return mutation(asset.id,async()=>mapWritebackPlan(await http.post('/v1/assets/'+uuid(asset.id)+'/writeback/plan',undefined,ctx)));
    },
    async run(limit,policy,ctx){checkLimit(limit);await policyCurrent(policy,true,ctx);return mutation('writeback-run',async()=>mapWritebackRun(await http.post('/v1/writeback/run',{limit},ctx)));},
    async reconcile(limit,policy,ctx){checkLimit(limit);await policyCurrent(policy,false,ctx);return mutation('writeback-reconcile',async()=>mapWritebackReconcile(await http.post('/v1/writeback/reconcile',{limit},ctx)));},
  };
}
export * from './maintenance-model.ts';
