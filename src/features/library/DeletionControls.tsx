import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useRevealPending } from '../../shared/ui/coordinated-reveal.tsx';
import type { DeletionController, DeletionTarget } from './deletion.ts';
import { deletionKey, emptyDeletionRecords, validDeletionReason } from './deletion.ts';
const empty=()=>emptyDeletionRecords;
const noop=()=>()=>{};
export function useDeletionRecords(controller:DeletionController|null|undefined){
  return useSyncExternalStore(controller?.subscribe??noop,controller?.getSnapshot??empty);
}
export function DeletionControls({controller,target}:{controller?:DeletionController|null;target:DeletionTarget|null}){
  const records=useDeletionRecords(controller);
  const key=target?deletionKey(target.ref):'';
  const assetId=target?.asset?.assetId??null,revision=target?.asset?.contentRevision??null;
  const instanceId=target?.ref.instanceId??'',postId=target?.ref.postId??'';
  const record=records[key];
  const [availability,setAvailability]=useState<{identity:string;reason:string|null}|null>(null);
  const [reason,setReason]=useState('');
  const [attempt,setAttempt]=useState(0);
  const [confirmation,setConfirmation]=useState<{target:DeletionTarget;identity:string}|null>(null);
  const open=confirmation!==null;
  const dialog=useRef<HTMLDialogElement>(null);
  const button=useRef<HTMLButtonElement>(null);
  const identity=JSON.stringify([key,assetId,revision]);
  const inspect=useCallback((signal:AbortSignal)=>{
    if(!controller||!instanceId||!postId)return Promise.resolve('尚未取得可刪除的目前 Booru Post。');
    return controller.inspect({ref:{instanceId,postId},asset:assetId&&revision?{assetId,contentRevision:revision,generation:null}:null},{signal});
  },[controller,instanceId,postId,assetId,revision]);
  useEffect(()=>{
    const ctrl=new AbortController();
    if(record&&record.phase!=='rejected')return;
    void inspect(ctrl.signal).then(value=>{if(!ctrl.signal.aborted)setAvailability({identity,reason:value});});
    return()=>ctrl.abort();
  },[inspect,identity,attempt,record]);
  useEffect(()=>{
    const modal=dialog.current;
    if(!open||!modal)return;
    if(!modal.open)modal.showModal();
    return()=>{if(modal.open)modal.close();button.current?.focus({preventScroll:true});};
  },[open]);
  const disabled=!controller||!target?'目前沒有可用的軟刪除契約或 Post。':record&&record.phase!=='rejected'?record.message:availability?.identity!==identity?'正在確認目前刪除能力。':availability.reason;
  useRevealPending(!!controller&&!!target&&(!record||record.phase==='rejected')&&availability?.identity!==identity);
  function submit(){
    if(disabled||!confirmation||confirmation.identity!==identity||!controller||!validDeletionReason(reason))return;
    const confirmed=confirmation.target, message=reason.trim();
    setConfirmation(null);setReason('');
    void controller.request(confirmed,message);
  }
  return <section className="inspector-stack" aria-label="圖片刪除管理">
    <h3>圖片管理</h3>
    <div className="button-row"><button ref={button} className="button" type="button" disabled={!!disabled} onClick={()=>{if(!target||disabled)return;setReason('');setConfirmation({target,identity});}}>Soft Delete / 軟刪除</button><button className="button" type="button" disabled>Hard Delete / 永久刪除</button></div>
    {disabled&&<p className="small muted" role="status">{disabled}</p>}
    <p className="small muted">目前後端未提供永久刪除契約。</p>
    {record?.phase==='unknown'&&target&&<button className="button small-button" onClick={()=>void controller?.reconcile(record.target)}>重新查證刪除狀態</button>}
    {disabled&&(!record||record.phase==='rejected')&&controller&&target&&<button className="button small-button" onClick={()=>{setAvailability(null);setAttempt(x=>x+1);}}>重新確認能力</button>}
    {record?.phase==='rejected'&&<p role="alert">{record.message}</p>}
    {open&&<dialog className="search-evidence-dialog" ref={dialog} aria-label="確認軟刪除" onCancel={e=>{e.preventDefault();setConfirmation(null);}}>
      <h2>確認軟刪除 #{confirmation?.target.ref.postId}</h2><p>此操作會將圖片從正常圖庫移除，不代表實體原圖或備份被永久清除。若有 Asset，後端需先記錄刪除意圖。</p>
      <label>刪除原因（必填、單行、最多 200 bytes）<input value={reason} onChange={e=>setReason(e.target.value)} maxLength={200}/></label>
      <div className="button-row"><button className="button" disabled={!!disabled||confirmation?.identity!==identity||!validDeletionReason(reason)} onClick={submit}>確認軟刪除一次</button><button className="button" onClick={()=>setConfirmation(null)}>返回</button></div>
    </dialog>}
  </section>;
}
