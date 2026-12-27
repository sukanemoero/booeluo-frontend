import type { Processing,ProcessingStage,RecoveryIntent } from './live.ts';

export type SummaryKind='unknown'|'unprocessed'|'running'|'complete'|'partial'|'failed'|'stopped';
export const processingLabels:Record<SummaryKind,string>={
  unknown:'處理狀態未知',unprocessed:'尚無 AI 處理紀錄',running:'處理中',complete:'已記錄 AI 處理完成',
  partial:'AI 部分完成',failed:'AI 處理失敗',stopped:'AI 處理未完成',
};
const localStages=new Set(['ingestion','security','security_scan','verify_stored','metadata','attributes','image_relationships','preprocess','snapshot','tag_writeback','writeback']);
const activeStates=new Set(['pending','queued','running','retry_wait','cancel_requested']);
export function summarizeProcessing(data:Processing|null,assetId:string|null,revision:number|null):SummaryKind {
  if(!assetId)return 'unprocessed';
  if(!data||data.assetId!==assetId||data.revision!==revision)return 'unknown';
  if(data.blocked&&data.blocked!=='another processing job is active')return 'unknown';
  if(data.busy)return 'running';
  const states=data.stages.filter(s=>!localStages.has(s.capability)&&s.latest).map(s=>s.latest!.state);
  if(!states.length)return 'unprocessed';
  if(states.some(s=>activeStates.has(s)))return 'running';
  if(states.includes('failed'))return states.includes('succeeded')?'partial':'failed';
  if(states.some(s=>s==='canceled'||s==='superseded'))return states.includes('succeeded')?'partial':'stopped';
  return states.every(s=>s==='succeeded')?'complete':'unknown';
}
export function processingHref(assetId:string,revision:number){return '/jobs/asset/'+encodeURIComponent(assetId)+'?revision='+revision;}
export function isCurrent(data:Processing|null,assetId:string,revision:number):data is Processing {
  return !!data&&data.assetId===assetId&&data.revision===revision;
}
export function repairStages(data:Processing,sourceJobId?:string):ProcessingStage[]{
  const seen=new Set<string>();
  return data.stages.filter(s=>{
    const e=s.latest;
    if(!e||e.state!=='failed'||!s.retry.supported||!s.retry.allowed||(sourceJobId&&e.jobId!==sourceJobId))return false;
    const key=e.jobId+':'+e.stepId;
    if(seen.has(key))return false;seen.add(key);return true;
  });
}
export function makeIntent(data:Processing,stage:ProcessingStage,mode:'retry'|'reprocess',key:string):RecoveryIntent|null {
  const e=stage.latest;
  if(data.busy||data.blocked||data.storage!=='stored'||!stage[mode].supported||!stage[mode].allowed||(mode==='retry'&&(!e||e.state!=='failed')))return null;
  return {assetId:data.assetId,revision:data.revision,generation:data.generation,capability:stage.capability,mode,key,...(mode==='retry'&&e?{jobId:e.jobId,stepId:e.stepId}:{})};
}
export function checkIntent(data:Processing,intent:RecoveryIntent):string|null {
  if(!isCurrent(data,intent.assetId,intent.revision)||data.generation!==intent.generation)return '圖片版本或 Generation 已變更';
  if(data.busy||data.blocked||data.storage!=='stored')return data.blocked??'有其他任務執行中或圖片尚未可靠儲存';
  if(intent.coreProfile){
    if(intent.mode!=='reprocess'||!data.coreProfileApply||!data.coreProfileTargets?.includes(intent.capability))
      return data.coreProfileReason??'後端尚未確認此能力的 Profile 套用資格';
    return null;
  }
  const stage=data.stages.find(s=>s.capability===intent.capability);
  if(!stage||!stage[intent.mode].supported||!stage[intent.mode].allowed)return stage?.[intent.mode].reason??'後端不允許此操作';
  if(intent.mode==='retry'&&(stage.latest?.state!=='failed'||stage.latest.jobId!==intent.jobId||stage.latest.stepId!==intent.stepId))return '失敗階段已更新或已修復';
  return null;
}
export function hasJobIssues(job:{state:string;partial?:boolean|null;outcome?:string|null;aiState?:string|null;progress?:{stateCounts?:Readonly<Record<string,number>>|null}|null}){
  return job.state==='failed'||job.state==='retry_wait'||job.partial===true||job.outcome==='partial'||job.aiState==='partial'||(job.progress?.stateCounts?.failed??0)>0;
}
