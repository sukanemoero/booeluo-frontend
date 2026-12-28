import { useCallback,useEffect,useRef,useState } from 'react';
import type { PostRef } from '../../core/contracts.ts';
import { safeError } from '../../core/errors.ts';
import { useRefreshingRequest } from '../../shared/use-request.ts';
import { Link } from '../../shared/navigation.tsx';
import { useRecovery } from '../image-recovery/ui.ts';
import type { LibraryAPI,NativeSimilarityRequest,NativeSimilarityResult } from './contract.ts';

export function NativeSimilarityPanel({api,refId}:{api:LibraryAPI;refId:PostRef}){
  const recovery=useRecovery().api;
  const [open,setOpen]=useState(false),[after,setAfter]=useState<string|undefined>();
  const [profileId,setProfileId]=useState(''),[role,setRole]=useState<NativeSimilarityRequest['role']>('semantic');
  const [result,setResult]=useState<NativeSimilarityResult|null>(null),[error,setError]=useState<string|null>(null),[busy,setBusy]=useState(false);
  const active=useRef<AbortController|null>(null);
  const pageRead=useRefreshingRequest(useCallback((signal:AbortSignal)=>open&&recovery?recovery.coreProfiles(after,{signal}):Promise.resolve(null),[open,recovery,after]));
  const page=pageRead.phase==='success'&&!pageRead.checking?pageRead.data:null;
  const profile=page?.items.find(p=>String(p.resourceId)===profileId);
  useEffect(()=>()=>{active.current?.abort();active.current=null;},[api,recovery,refId.instanceId,refId.postId]);
  if(!recovery||!api.nativeSimilar)return null;
  function reset(){setResult(null);setError(null);}
  async function search(){
    if(!profile||!api.nativeSimilar||!recovery||active.current)return;
    const c=new AbortController();active.current=c;setBusy(true);reset();
    const req:NativeSimilarityRequest={resourceId:profile.resourceId,revisionId:profile.revisionId,role,topK:20};
    try{
      await recovery.verifyCoreProfile(profile,{signal:c.signal});
      if(c.signal.aborted)return;
      const found=await api.nativeSimilar(refId,req,{signal:c.signal});
      if(!c.signal.aborted)setResult(found);
    }catch(e){if(!c.signal.aborted)setError(safeError(e).message);}
    finally{if(active.current===c){active.current=null;setBusy(false);}}
  }
  return <section className="inspector-stack" aria-label="原生圖片相似搜尋">
    <div className="button-row"><h3>相似圖片</h3><button type="button" className="button small-button" disabled={busy} aria-expanded={open} onClick={()=>{setOpen(v=>!v);setProfileId('');setAfter(undefined);reset();}}>{open?'收合':'使用既有向量搜尋'}</button></div>
    {open&&<>
      <p className="muted small">只比較本人有權讀取、使用相同 Profile 修訂且已產生目前向量的原生圖片。此次搜尋不會送出模型請求，也不會消耗預算。</p>
      {pageRead.checking?<p role="status">讀取 Profile…</p>:pageRead.phase==='error'?<p role="alert">{pageRead.error.message}</p>:page&&<>
        <label>Profile<select value={profileId} disabled={busy} onChange={e=>{setProfileId(e.target.value);reset();}}>
          <option value="">請選擇</option>{page.items.map(p=><option key={p.resourceId} value={String(p.resourceId)}>{p.name} · Revision {p.revisionId}</option>)}
        </select></label>
        <div className="button-row">
          <button type="button" className="button small-button" disabled={busy||!after} onClick={()=>{setAfter(undefined);setProfileId('');reset();}}>第一頁</button>
          <button type="button" className="button small-button" disabled={busy||!page.next} onClick={()=>{setAfter(page.next??undefined);setProfileId('');reset();}}>下一頁</button>
          <button type="button" className="button small-button" disabled={busy} onClick={()=>{setProfileId('');reset();pageRead.refresh();}}>重新讀取</button>
        </div>
      </>}
      <label>向量表示<select value={role} disabled={busy} onChange={e=>{setRole(e.target.value==='embedding'?'embedding':e.target.value==='affective'?'affective':'semantic');reset();}}>
        <option value="semantic">Semantic</option><option value="affective">Affective</option><option value="embedding">Full-image Embedding</option>
      </select></label>
      <button type="button" className="button primary" disabled={busy||!profile} onClick={()=>void search()}>{busy?'查證並搜尋中…':'搜尋相似圖片'}</button>
      {error&&<p role="alert">{error}</p>}
      {result&&<div aria-live="polite">
        <p>Revision {result.revisionId} · {result.role} · {result.hits.length} 筆結果</p>
        {!result.complete&&<p role="status">已達候選驗證上限，結果可能不完整。</p>}
        {!result.hits.length?<p className="small muted">沒有符合條件的其他圖片。</p>:<ul>{result.hits.map(h=><li key={h.postId}><Link href={'/posts/core/'+h.postId}>Post #{h.postId}</Link> · 距離 {h.distance.toFixed(4)}</li>)}</ul>}
        <p className="small muted">距離越小越相似，不是信心百分比。每張圖仍須透過 Core 圖庫讀取。</p>
      </div>}
    </>}
  </section>;
}
