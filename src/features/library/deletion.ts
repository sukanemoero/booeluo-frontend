import type { AssetRef, PostRef, RequestContext, Unsubscribe } from '../../core/contracts.ts';
import { AppError, safeError } from '../../core/errors.ts';
import { record, uuid } from '../../infrastructure/http/client.ts';
import type { WritableJsonClient } from '../../infrastructure/http/client.ts';
import type { LibraryAPI, Post } from './contract.ts';
import { mapBooruPost } from './live.ts';

export type DeletionTarget = Readonly<{ ref:PostRef; asset:AssetRef|null }>;
export type DeletionRecord = Readonly<{target:DeletionTarget; phase:'pending'|'unknown'|'deleted'|'rejected';message:string}>;
export type DeletionRecords = Readonly<Record<string,DeletionRecord>>;
export const emptyDeletionRecords:DeletionRecords=Object.freeze({});
export const deletionKey=(ref:PostRef)=>ref.instanceId+':'+ref.postId;
export function deletionVisibility(records:DeletionRecords,ref:PostRef|null|undefined,assetId:string|null|undefined):'visible'|'blocked'|'deleted' {
  const matches=Object.values(records).filter(r=>(ref&&deletionKey(r.target.ref)===deletionKey(ref))||(assetId&&r.target.asset?.assetId===assetId));
  if(matches.some(r=>r.phase==='deleted'))return 'deleted';
  return matches.some(r=>r.phase==='pending'||r.phase==='unknown')?'blocked':'visible';
}
export function validDeletionReason(reason:string):boolean {
  return !!reason.trim() && new TextEncoder().encode(reason.trim()).length<=200 && !/[\u0000-\u001f\u007f]/.test(reason);
}
function sameTarget(post:Post,target:DeletionTarget):boolean {
  return deletionKey(post.ref)===deletionKey(target.ref)&&
    (post.asset?.assetId??null)===(target.asset?.assetId??null)&&
    (post.asset?.contentRevision??null)===(target.asset?.contentRevision??null);
}
function denied(message:string):never {throw new AppError('forbidden',message);}
const reasons:Record<string,string>={admin_only:'需要目前圖庫讀取身分具管理員權限。',edits_disabled:'後端未啟用編輯。',guard_unavailable:'後端安全閘尚未就緒。',post_deleted:'圖片已軟刪除。'};
/** One in-memory controller per authenticated application scope. A lost
 * response is a locked record, not permission to retry or cancel an intent. */
export class DeletionController {
  private records:DeletionRecords=emptyDeletionRecords;
  private readonly listeners=new Set<()=>void>();
  private readonly active=new Map<string,AbortController>();
  private disposed=false;
  private readonly http:WritableJsonClient;
  private readonly library:Pick<LibraryAPI,'getPost'>;
  private readonly available:()=>boolean;
  constructor(http:WritableJsonClient,library:Pick<LibraryAPI,'getPost'>,available:()=>boolean){this.http=http;this.library=library;this.available=available;}
  getSnapshot=()=>this.records;
  subscribe=(listener:()=>void):Unsubscribe=>{this.listeners.add(listener);return()=>{this.listeners.delete(listener);};};
  private publish(target:DeletionTarget,phase:DeletionRecord['phase'],message:string){
    if(this.disposed)return;
    this.records=Object.freeze({...this.records,[deletionKey(target.ref)]:Object.freeze({target,phase,message})});
    for(const listener of this.listeners)listener();
  }
  async inspect(target:DeletionTarget,ctx?:RequestContext):Promise<string|null>{
    if(this.disposed||!this.available())return '圖庫服務或刪除能力尚未確認。';
    try{
      const [post,diagnostics]=await Promise.all([this.library.getPost(target.ref,ctx),this.http.get('/v1/frontend/diagnostics',undefined,ctx)]);
      if(!sameTarget(post,target))return '圖片或 Asset 版本已變更；請重新讀取。';
      if(!post.status||post.status==='deleted')return '圖片狀態不可用或已刪除。';
      if(post.edits?.delete?.supported!==true)return reasons[post.edits?.delete?.reason??'']??'後端未確認目前圖片的軟刪除權限。';
      if(record(diagnostics).admin_writes_enabled!==true)return '本機 Gateway 尚未開啟管理寫入。';
      return null;
    }catch(e){return safeError(e).message;}
  }
  async request(target:DeletionTarget,reason:string):Promise<void>{
    const key=deletionKey(target.ref),prior=this.records[key];
    if(this.disposed||this.active.has(key)||(prior&&prior.phase!=='rejected')||!validDeletionReason(reason))return;
    const ctrl=new AbortController();this.active.set(key,ctrl);
    const timer=setTimeout(()=>ctrl.abort(),30000);
    const ctx={signal:ctrl.signal};
    this.publish(target,'pending','正在確認能力與刪除目標。');
    let sent=false;
    try{
      const disabled=await this.inspect(target,ctx);
      if(disabled)denied(disabled);
      if(ctrl.signal.aborted||!this.available())denied('目前無法確認刪除能力。');
      if(target.asset){
        sent=true;
        record(await this.http.post('/v1/assets/'+uuid(target.asset.assetId)+'/deletion-intent',{reason:reason.trim()},ctx));
        const after=await this.library.getPost(target.ref,ctx);
        if(!sameTarget(after,target))throw new AppError('conflict','Asset 綁定已變更；停止後續刪除。');
        if(after.status==='deleted'){this.publish(target,'deleted','已核對軟刪除；衍生資料生命週期待後端對帳。');return;}
        if(after.edits?.delete?.supported!==true||!this.available()||ctrl.signal.aborted)denied('目前刪除能力已變更；保留待對帳意圖。');
      }
      if(!/^[1-9][0-9]{0,15}$/.test(target.ref.postId)||!Number.isSafeInteger(Number(target.ref.postId)))throw new AppError('validation','無效的圖片 ID。');
      sent=true;
      const result=mapBooruPost(await this.http.delete('/v1/booru/posts/'+target.ref.postId,ctx,{query:{reason:reason.trim()}}));
      if(deletionKey(result.ref)!==key||result.status!=='deleted')throw new AppError('acceptance_unknown','尚未確認軟刪除。');
      this.publish(target,'deleted','已核對軟刪除；不代表永久刪除或衍生資料已清除。');
    }catch(e){this.publish(target,sent?'unknown':'rejected',safeError(e).message+(sent?'；停止重送，請查證 Post 與生命週期。':''));}
    finally{clearTimeout(timer);if(this.active.get(key)===ctrl)this.active.delete(key);}
  }
  async reconcile(target:DeletionTarget):Promise<void>{
    const key=deletionKey(target.ref);
    if(this.disposed||this.active.has(key)||this.records[key]?.phase!=='unknown')return;
    const ctrl=new AbortController();this.active.set(key,ctrl);
    const timer=setTimeout(()=>ctrl.abort(),10000);
    try{
      const post=await this.library.getPost(target.ref,{signal:ctrl.signal});
      if(ctrl.signal.aborted)return;
      if(deletionKey(post.ref)===key&&post.status==='deleted')this.publish(target,'deleted','已核對軟刪除；衍生資料生命週期仍須後端對帳。');
      else this.publish(target,'unknown','尚未確認刪除。可能存在未決意圖；不會重送或自動取消意圖。');
    }catch(e){this.publish(target,'unknown',safeError(e).message+'；尚未確認，禁止重送。');}
    finally{clearTimeout(timer);if(this.active.get(key)===ctrl)this.active.delete(key);}
  }
  dispose(){this.disposed=true;for(const ctrl of this.active.values())ctrl.abort();this.active.clear();this.records=emptyDeletionRecords;this.listeners.clear();}
}
