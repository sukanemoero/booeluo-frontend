import { useCallback, useEffect, useRef, useState } from 'react';
import type { PostRef } from '../../core/contracts.ts';
import { safeError } from '../../core/errors.ts';
import { useRefreshingRequest } from '../../shared/use-request.ts';
import type { LibraryAPI } from './contract.ts';

export function NativeMediaLinkPanel({api,refId}:{api:LibraryAPI;refId:PostRef}){
  const {instanceId,postId}=refId;
  const read=useRefreshingRequest(useCallback((signal:AbortSignal)=>api.getNativeMediaLink!({instanceId,postId},{signal}),[api,instanceId,postId]));
  const [busy,setBusy]=useState(false);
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
  return <section className="inspector-stack" aria-label="Core 原生分析資產">
    <h3>AI 分析資產</h3>
    {read.checking?<p role="status" className="muted small">正在查證原生媒體連結…</p>:
      read.phase==='error'?<p className="muted small" role="status">{read.error.code==='not_found'?'此圖片不具備目前支援的原生來源，或你不是圖片擁有者。':read.error.message}</p>:
      read.phase==='success'&&<>
        {read.data.state==='linked'?<>
          <p role="status">已連結原生媒體 · Revision {read.data.assetRevision}</p>
          <p className="small muted">Asset ID：<code style={{overflowWrap:'anywhere'}}>{read.data.assetId}</code></p>
        </>:<button type="button" className="button small-button" disabled={busy} onClick={()=>void link()}>{busy?'連結中…':'連結分析資產'}</button>}
        <p className="muted small">原圖仍由 Core 儲存。連結只登記資產身分，不會重新上傳、啟動 AI、授予外傳權限或消耗預算。原生媒體執行尚未開放。</p>
      </>}
    {notice&&<p role="alert" className="small">{notice}</p>}
    <button type="button" className="button small-button" disabled={busy||read.checking} onClick={()=>{setNotice(null);read.refresh();}}>重新查證連結</button>
  </section>;
}
