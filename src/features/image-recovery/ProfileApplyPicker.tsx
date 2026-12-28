import { useCallback, useState } from 'react';
import { useRefreshingRequest } from '../../shared/use-request.ts';
import type { Processing,RecoveryAPI,RecoveryIntent } from './live.ts';

export function ProfileApplyPicker({api,current,allowed,onSelect,label}:{
  api:RecoveryAPI;current:Processing;allowed:boolean;onSelect:(intent:RecoveryIntent)=>void;label:(capability:string)=>string;
}){
  const [open,setOpen]=useState(false);
  const [cursor,setCursor]=useState<string|undefined>(undefined);
  const [profileId,setProfileId]=useState('');
  const [target,setTarget]=useState('');
  const read=useRefreshingRequest(useCallback((signal:AbortSignal)=>open?api.coreProfiles(cursor,{signal}):Promise.resolve(null),[api,open,cursor]));
  const page=read.phase==='success'&&!read.checking?read.data:null;
  // Default is a convenience, not a new admission path. No fallback to
  // another revision if the saved selection is stale or unavailable.
  const preferred=useRefreshingRequest(useCallback((signal:AbortSignal)=>open?api.personalAnalysisProfile({signal}):Promise.resolve(null),[api,open]));
  const saved=preferred.phase==='success'&&!preferred.checking&&preferred.data?.state==='ready'?preferred.data.profile:null;
  const selected=profileId==='personal-default'?saved:page?.items.find(p=>String(p.resourceId)===profileId)??null;
  const resolved=useRefreshingRequest(useCallback((signal:AbortSignal)=>selected?api.verifyCoreProfile(selected,{signal}):Promise.resolve(null),[api,selected]));
  const ready=allowed&&!!selected&&!resolved.checking&&resolved.phase==='success'&&
    resolved.data?.resourceId===selected.resourceId&&resolved.data?.revisionId===selected.revisionId&&
    current.coreProfileTargets?.includes(target);
  function changePage(after:string|undefined){setProfileId('');setCursor(after);}
  return <section className="recovery-confirm" aria-label="套用 Core Profile">
    <div className="button-row"><strong>套用 Core Profile</strong><button type="button" className="button small-button" aria-expanded={open}
      disabled={!allowed||!current.coreProfileTargets?.length} onClick={()=>{setOpen(v=>!v);setProfileId(open?'':'personal-default');setTarget('');setCursor(undefined);}}>{open?'收合':'選擇 Profile'}</button></div>
    {current.coreProfileReason&&<p className="small muted" role="status">{current.coreProfileReason}</p>}
    {!current.coreProfileTargets?.length&&!current.coreProfileReason&&<p className="small muted">尚無已確認可套用的能力。</p>}
    {open&&<>
      <p className="small muted">選擇目前可見的 Active Profile，再查證整個依賴圖的使用權限。提交會固定此 Revision；不會切換全域設定，也不會自動授予外傳權限。</p>
      {preferred.checking?<p className="small muted" role="status">查證個人預設…</p>:preferred.phase==='error'?<p className="small muted">個人預設無法讀取；仍可手動選擇。</p>:
        preferred.data?.state==='stale'?<p role="status" className="small muted">個人預設修訂已更新，請手動選擇或至 Settings 更新預設。</p>:
        preferred.data?.state==='unavailable'?<p role="status" className="small muted">個人預設已不可使用，請重新選擇。</p>:null}
      <label>Profile
        <select aria-label="Profile" value={profileId==='personal-default'&&!saved?'':profileId} disabled={!allowed} onChange={e=>setProfileId(e.target.value)}>
          <option value="">請選擇</option>
          {saved&&<option value="personal-default">個人預設：{saved.name} · Revision {saved.revisionId}</option>}
          {page?.items.map(p=><option key={p.resourceId} value={String(p.resourceId)}>{p.name} · Revision {p.revisionId}</option>)}
        </select>
      </label>
      {read.checking?<p role="status">讀取 Profile…</p>:read.phase==='error'?<p role="alert">{read.error.message}</p>:page&&<>
        {!page.items.length&&<p>此頁沒有可見的 Active Profile。</p>}
        <div className="button-row"><button type="button" className="button small-button" disabled={!allowed||!cursor} onClick={()=>changePage(undefined)}>第一頁</button>
          <button type="button" className="button small-button" disabled={!allowed||!page.next} onClick={()=>changePage(page.next??undefined)}>下一頁</button>
          <button type="button" className="button small-button" disabled={!allowed} onClick={()=>{setProfileId('');read.refresh();}}>重新讀取</button></div>
      </>}
      {selected&&(resolved.checking?<p role="status">查證 Profile 使用權限…</p>:resolved.phase==='error'?<p role="alert">{resolved.error.message}</p>:resolved.data?<p className="small">已確認使用權限 · Revision {selected.revisionId}</p>:null)}
      <label>處理能力
        <select aria-label="處理能力" value={target} disabled={!allowed} onChange={e=>setTarget(e.target.value)}>
          <option value="">請選擇</option>
          {current.coreProfileTargets?.map(t=><option key={t} value={t}>{label(t)}</option>)}
        </select>
      </label>
      <button type="button" className="button primary" disabled={!ready} onClick={()=>{
        if(!ready||!selected)return;
        onSelect({assetId:current.assetId,revision:current.revision,generation:current.generation,capability:target,mode:'reprocess',key:crypto.randomUUID(),coreProfile:selected});
        setOpen(false);
      }}>檢查並確認套用</button>
    </>}
  </section>;
}
