import { useEffect, useRef, useState } from 'react';
import { safeError } from '../../core/errors.ts';
import type { LiveAnalysisRead, LiveEvidence } from './live.ts';

/** Asset-wide approval, not a per-revision promise. Refresh remains a separate explicit action. */
export function TransferApprovalControl({api,data,reload,blocked=false,onBusyChange,onChanged}:{api:LiveAnalysisRead;data:LiveEvidence;reload:()=>void;blocked?:boolean;onBusyChange?:(busy:boolean)=>void;onChanged?:()=>void}) {
  const [confirmed,setConfirmed]=useState(false),[note,setNote]=useState(''),[busy,setBusy]=useState(false),[locked,setLocked]=useState(false),[message,setMessage]=useState('');
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>{pending.current?.abort();pending.current=null;},[]);
  const active=data.approval.value;
  const current=data.revision===data.asset?.currentRevision;
  const stored=data.asset?.revisions.some(r=>r.revision===data.revision&&r.storageState==='stored')===true;
  const canChange=!blocked&&active!==null&&current&&(active||stored);
  async function submit(){
    if(!data.assetId||data.revision===null||active===null||!canChange||!confirmed||locked||pending.current)return;
    const ctrl=new AbortController();pending.current=ctrl;setBusy(true);onBusyChange?.(true);setConfirmed(false);setMessage('');
    try{
      await api.setTransferApproval(data.assetId,data.revision,active,!active,note,true,{signal:ctrl.signal});
      if(pending.current===ctrl){setLocked(true);setMessage('後端已回應。請重新讀取確認有效核准；不會自動開始分析。');}
    }catch(e){if(pending.current===ctrl){setLocked(true);setMessage(safeError(e).message+' 請重新讀取，不會自動重送。');}}
    finally{if(pending.current===ctrl){pending.current=null;setBusy(false);onBusyChange?.(false);onChanged?.();}}
  }
  return <section className="panel panel-body"><h3>Asset 外傳核准</h3><p>目前狀態：{active===null?'未確認':active?'有效':'沒有有效核准'}</p>
    <p className="muted small">授權範圍為整個 Asset 的 external_model，不是單一 Revision 或 Provider。送出資料仍受 Backend 設定及每次授權檢查限制。撤銷不能召回已送出的請求。</p>
    {!active&&<label>備註（選填）<input maxLength={512} value={note} disabled={!canChange||busy||locked} onChange={e=>{setNote(e.target.value);setConfirmed(false);}}/></label>}
    <label className="checkbox-label"><input type="checkbox" checked={confirmed} disabled={!canChange||busy||locked} onChange={e=>setConfirmed(e.target.checked)}/>{active?'確認撤銷此 Asset 的外傳核准。':'確認此 Asset 圖片及其衍生資料可送往已核准的外部模型。'}</label>
    <div className="button-row"><button type="button" className="button" disabled={!canChange||!confirmed||busy||locked} onClick={()=>void submit()}>{active?'撤銷核准':'建立核准'}</button><button type="button" className="button" disabled={busy||blocked} onClick={reload}>重新讀取</button></div>{message&&<p role="status">{message}</p>}
  </section>;
}
