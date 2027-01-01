import { useCallback, useEffect, useRef, useState } from 'react';
import type { PostRef } from '../../core/contracts.ts';
import { safeError } from '../../core/errors.ts';
import { useRefreshingRequest } from '../../shared/use-request.ts';
import {AdoptTags} from './LibraryTools.tsx';
import type { LibraryAPI,Post } from './contract.ts';
import { StepRepairPanel } from '../image-recovery/ui.ts';
import { NativeSimilarityPanel } from './NativeSimilarityPanel.tsx';
import { SnapshotUnderstanding } from '../analysis/snapshot/ui.ts';
import { TagChips } from '../../shared/ui/TagChips.tsx';

export function NativeMediaLinkPanel({api,refId,canWrite,post,reload}:{api:LibraryAPI;refId:PostRef;canWrite:boolean;post:Post;reload:()=>void}){
  const {instanceId,postId}=refId;
  const read=useRefreshingRequest(useCallback((signal:AbortSignal)=>api.getNativeMediaLink!({instanceId,postId},{signal}),[api,instanceId,postId]));
  const [busy,setBusy]=useState(false),[processing,setProcessing]=useState(false),[confirmed,setConfirmed]=useState(false);
  const [notice,setNotice]=useState<string|null>(null);
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>{pending.current?.abort();pending.current=null;},[api,instanceId,postId]);
  async function link(){
    if(pending.current||read.checking||read.phase!=='success'||read.data.state!=='unlinked')return;
    const controller=new AbortController();
    pending.current=controller;setBusy(true);setNotice(null);
    try{
      await api.linkNativeMedia!({instanceId,postId},{signal:controller.signal});
      if(!controller.signal.aborted)read.refresh();
    }catch(error){
      if(!controller.signal.aborted){
        setNotice(safeError(error).message+'。可重新查證；重複連結不會建立第二份資產。');
        read.refresh();
      }
    }finally{
      if(pending.current===controller){pending.current=null;setBusy(false);}
    }
  }
  async function consent(){
    if(pending.current||processing||!confirmed||read.checking||read.phase!=='success'||!api.setNativeTransferApproval)return;
    const current=read.data;
    if(current.state!=='linked'||current.transferApproved===null||(!current.analysisReady&&!current.transferApproved))return;
    const controller=new AbortController();pending.current=controller;setBusy(true);setConfirmed(false);setNotice(null);
    try{
      await api.setNativeTransferApproval({instanceId,postId},current,!current.transferApproved,{signal:controller.signal});
      if(!controller.signal.aborted){setNotice('請核對最新核准狀態；未自動開始分析。');read.refresh();}
    }catch(error){if(!controller.signal.aborted){setNotice(safeError(error).message+'。請重新查證，不會自動重送。');read.refresh();}}
    finally{if(pending.current===controller){pending.current=null;setBusy(false);}}
  }
  return <section className="inspector-stack" aria-label="Core 原生分析資產">
    <h3>AI 分析資產</h3>
    {read.checking?<p role="status" className="muted small">正在查證原生媒體連結…</p>:
      read.phase==='error'?<p className="muted small" role="status">{read.error.code==='not_found'?'此圖片不具備目前支援的原生來源，或你不是圖片擁有者。':read.error.message}</p>:
      read.phase==='success'&&<>
        {read.data.state==='linked'?<>
          <p role="status">已連結原生媒體 · Revision {read.data.assetRevision}</p>
          <p className="small muted">Asset ID：<code style={{overflowWrap:'anywhere'}}>{read.data.assetId}</code></p>
        </>:<><p role="status">圖片已儲存，尚未分析</p><button type="button" className="button small-button" disabled={busy} onClick={()=>void link()}>{busy?'連結中…':'連結分析資產'}</button></>}
        <p className="muted small">原圖仍由 Core 儲存。連結不會重新上傳、啟動 AI、授予外傳權限或消耗預算。</p>
        {read.data.state==='linked'&&<>
          {!read.data.analysisReady&&<p role="status">原生媒體執行尚未取得可用契約。</p>}
          <p>模型外傳核准：{read.data.transferApproved===null?'尚未確認':read.data.transferApproved?'有效':'未核准'}</p>
          {api.setNativeTransferApproval&&read.data.transferApproved!==null&&(read.data.analysisReady||read.data.transferApproved)&&<>
            <p className="muted small">核准只適用此 Asset 的原圖與衍生資料。撤銷不會召回已送出的請求。</p>
            <label className="checkbox-label"><input type="checkbox" checked={confirmed} disabled={busy||processing} onChange={e=>setConfirmed(e.target.checked)}/>{read.data.transferApproved?'確認撤銷外傳核准':'確認此圖片及衍生資料可送往已核准的外部模型'}</label>
            <button type="button" className="button small-button" disabled={!confirmed||busy||processing} onClick={()=>void consent()}>{read.data.transferApproved?'撤銷核准':'建立核准'}</button>
          </>}
          {read.data.analysisReady&&read.data.assetId&&read.data.assetRevision!==null&&<StepRepairPanel key={read.data.assetId+':'+read.data.generation}
            assetId={read.data.assetId} revision={read.data.assetRevision} disabled={busy||read.data.transferApproved!==true}
            onBusyChange={setProcessing}/>}
          {api.nativeSimilar&&<NativeSimilarityPanel key={read.data.assetId+':'+read.data.generation} api={api} refId={refId}/>}
          {read.data.snapshot?.content&&<section className="inspector-stack" aria-label="原生圖片分析結果">
            <h3>分析結果 · Snapshot {read.data.snapshot.version}</h3>
            {canWrite&&!read.checking&&<AdoptTags key={read.data.snapshot.id+':'+read.data.snapshot.version} api={api} post={post} version={read.data.snapshot.id+':'+read.data.snapshot.version} tags={(read.data.snapshot.content.tags??[]).map(t=>t.tag)} reload={reload}/>}
            <SnapshotUnderstanding content={read.data.snapshot.content} view="overview"/>
            {!!read.data.snapshot.content.tags?.length&&<><h4>採用的標籤</h4><TagChips tags={read.data.snapshot.content.tags.map(t=>t.tag)}/></>}
            <p className="small muted">已保存的模型分析快照。完成後可重新查證取得最新成果，不會自動寫回 Core 標籤。</p>
          </section>}
        </>}
      </>}
    {notice&&<p role="alert" className="small">{notice}</p>}
    <button type="button" className="button small-button" disabled={busy||processing||read.checking} onClick={()=>{setNotice(null);setConfirmed(false);read.refresh();}}>重新查證連結與成果</button>
  </section>;
}
