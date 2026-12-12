import type { RequestContext,MutationOutcome } from '../../core/contracts.ts';
import { AppError,safeError } from '../../core/errors.ts';
import { array,bool,record,uuid,type JsonClient } from '../../infrastructure/http/client.ts';
import { requireAdminWrite } from '../../infrastructure/http/admin-write.ts';
import { mapAsset } from './evidence-model.ts';
import { mapSnapshot,type Snapshot } from './snapshot-model.ts';
export type CorrectionTarget=Readonly<{assetId:string;revision:number;generation:number;snapshotId:string|null}>;
export type HumanCorrection=Readonly<{kind:'tag';tag:string;namespace:string;action:'assert'|'reject'}|{kind:'caption';text:string}>;
export type RebuildReport=Readonly<{changed:boolean;snapshot:Snapshot;invalidatedEmbeddings:readonly string[];retiredEdges:readonly string[];createdEdges:readonly string[];reviewItems:readonly string[]}>;
export type CorrectionReport=Readonly<{observationId:string|null;rebuild:RebuildReport|null}>;
export interface KnowledgeCorrectionAPI {
  check(target:CorrectionTarget,ctx?:RequestContext):Promise<void>;
  correct(target:CorrectionTarget,correction:HumanCorrection,ctx?:RequestContext):Promise<MutationOutcome<CorrectionReport>>;
  rebuild(target:CorrectionTarget,ctx?:RequestContext):Promise<MutationOutcome<CorrectionReport>>;
}
const bytes=(s:string)=>new TextEncoder().encode(s).length;
function checked(c:HumanCorrection) {
  if(c.kind==='caption'){const text=c.text.trim();if(!text||bytes(text)>1024||/[\u0000\u007f]/.test(text))throw new AppError('validation','描述須為 1–1024 UTF-8 bytes。');return {kind:'caption',value:{text}};}
  const tag=c.tag.trim(),namespace=c.namespace.trim();
  if(!tag||bytes(tag)>256||!/^[A-Za-z0-9_.:-]{1,64}$/.test(namespace)||/[\u0000-\u0020\u007f]/.test(tag)||(c.action!=='assert'&&c.action!=='reject'))throw new AppError('validation','標籤須為單一名稱，namespace 格式須有效。');
  return {kind:'tag',value:{tag,namespace,action:c.action}};
}
function mapRebuild(raw:unknown,target:CorrectionTarget):RebuildReport {
  const r=record(raw);
  return {changed:bool(r.changed),snapshot:mapSnapshot(r.snapshot,target.assetId,target.revision),invalidatedEmbeddings:array(r.invalidated_embeddings).map(uuid),retiredEdges:array(r.retired_edges).map(uuid),createdEdges:array(r.created_edges).map(uuid),reviewItems:array(r.review_items_proposed).map(uuid)};
}
export function createKnowledgeCorrectionAPI(http:JsonClient):KnowledgeCorrectionAPI {
  async function check(target:CorrectionTarget,ctx?:RequestContext) {
    const id=uuid(target.assetId);await requireAdminWrite(http,ctx);
    const a=mapAsset(await http.get('/v1/assets/'+id,undefined,ctx),id);
    if(a.currentRevision!==target.revision||a.generation!==target.generation||a.lifecycle!=='active'||!a.revisions.some(r=>r.revision===target.revision&&r.lifecycle==='active'&&r.storageState==='stored'))throw new AppError('conflict','目前資產版本、生命週期或儲存狀態已變更。');
    let snapshot:Snapshot|null=null;
    try{snapshot=mapSnapshot(await http.get('/v1/assets/'+id+'/snapshot',{revision:target.revision},ctx),id,target.revision);}
    catch(e){if(!(e instanceof AppError&&e.code==='not_found'))throw e;}
    if((snapshot?.id??null)!==target.snapshotId)throw new AppError('conflict','語意 Snapshot 已變更，請重新讀取。');
  }
  async function mutate(target:CorrectionTarget,action:()=>Promise<CorrectionReport>):Promise<MutationOutcome<CorrectionReport>> {
    try{return {kind:'confirmed',value:await action()};}catch(e){if(['acceptance_unknown','unavailable','timeout','offline','canceled','unknown'].includes(safeError(e).code))return {kind:'ambiguous',intentId:target.assetId,reconciliationRequired:true};throw e;}
  }
  return {check,
    async correct(target,correction,ctx){
      const body=checked(correction);await check(target,ctx);
      return mutate(target,async()=>{const r=record(await http.post('/v1/assets/'+uuid(target.assetId)+'/observations',{revision:target.revision,...body},ctx));return {observationId:uuid(r.observation_id),rebuild:r.rebuild==null?null:mapRebuild(r.rebuild,target)};});
    },
    async rebuild(target,ctx){
      await check(target,ctx);
      return mutate(target,async()=>({observationId:null,rebuild:mapRebuild(await http.post('/v1/assets/'+uuid(target.assetId)+'/snapshot/rebuild',undefined,ctx,{query:{revision:target.revision,writeback:'false'}}),target)}));
    }
  };
}
