import { createContext, useContext, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from '../../shared/navigation.tsx';
import { useRequest } from '../../shared/use-request.ts';
import { safeError } from '../../core/errors.ts';
import type { RecoveryAPI, RecoveryIntent, ProcessingStage } from './live.ts';
import './panel.css';

const Context=createContext<RecoveryAPI|null>(null);
export function RecoveryProvider({api,children}:{api:RecoveryAPI|null;children:ReactNode}){return <Context.Provider value={api}>{children}</Context.Provider>;}
const names:Record<string,string>={image_relationships:'圖片關聯',attributes:'影像屬性',ingestion:'入庫',security:'安全檢查',vision:'視覺分析',content_rating:'內容分級',embed_image:'影像向量',embed_semantic:'語意向量',embed_affective:'氛圍向量',embed_subject:'主體向量',embed_enriched:'融合向量',region_detect:'區域偵測',embed_region:'區域向量',compare_select:'比較候選',snapshot:'語意快照'};
const relations:Record<string,string>={PIXEL_EQUIVALENT:'像素相同',METADATA_VARIANT_OF:'Metadata 變體',FORMAT_VARIANT_OF:'格式變體',RESOLUTION_VARIANT_OF:'解析度變體',COMPRESSION_VARIANT_OF:'壓縮變體',CROP_OF:'裁切候選',SIMILAR_VISUAL:'視覺相似'};
const name=(s:string)=>names[s]??s;
const results:Record<string,string>={available:'有效成果可用',missing:'未有有效成果',unknown:'成果未確認',unavailable:'目前不可用'};
export function RecoveryPanel({assetId,revision}:{assetId:string;revision:number}){
  const api=useContext(Context);
  const [open,setOpen]=useState(false);
  return <section className="recovery-panel"><button className="button small-button" type="button" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>Processing / 關聯圖片 {open?'▾':'▸'}</button>
    {open&&(api?<RecoveryBody key={assetId+':'+revision} api={api} assetId={assetId} revision={revision}/>:<p className="muted small">離線模式：未取得處理能力及關聯。</p>)}</section>;
}
function RecoveryBody({api,assetId,revision}:{api:RecoveryAPI;assetId:string;revision:number}){
  const status=useRequest(useCallback((signal:AbortSignal)=>api.processing(assetId,{signal}),[api,assetId]));
  const [relCursor,setRelCursor]=useState<string|undefined>(undefined),[historyCursor,setHistoryCursor]=useState<string|undefined>(undefined);
  const rel=useRequest(useCallback((signal:AbortSignal)=>api.relationships(assetId,relCursor,{signal}),[api,assetId,relCursor]));
  const history=useRequest(useCallback((signal:AbortSignal)=>api.history(assetId,revision,historyCursor,{signal}),[api,assetId,revision,historyCursor]));
  const [choice,setChoice]=useState<RecoveryIntent|null>(null);
  const [message,setMessage]=useState(''),[job,setJob]=useState<string|null>(null),[busy,setBusy]=useState(false);
  const [unresolved,setUnresolved]=useState<RecoveryIntent|null>(()=>api.pending(assetId));
  const running=useRef(false);
  const live=useRef(true);
  useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  const current=status.phase==='success'&&status.data.revision===revision?status.data:null;
  const refresh=()=>{status.refresh();rel.refresh();history.refresh();};
  useEffect(()=>{if(!current?.busy)return;const t=window.setTimeout(status.refresh,6000);return()=>window.clearTimeout(t);},[current,status.refresh]);
  function choose(stage:ProcessingStage,mode:'retry'|'reprocess'){
    if(!current||!stage[mode].supported||!stage[mode].allowed||running.current||unresolved)return;
    const e=stage.latest;if(mode==='retry'&&!e)return;
    setChoice({assetId,revision,generation:current.generation,capability:stage.capability,mode,key:crypto.randomUUID(),...(mode==='retry'&&e?{jobId:e.jobId,stepId:e.stepId}:{})});
  }
  async function submit(intent:RecoveryIntent){
    if(running.current)return;
    running.current=true;setBusy(true);setChoice(null);setMessage('');setJob(null);
    try{const j=await api.submit(intent);if(live.current){setJob(j.id);setMessage('工作已受理，並非處理完成。');}}
    catch(e){if(live.current)setMessage(safeError(e).message);}
    finally{running.current=false;if(live.current){setBusy(false);setUnresolved(api.pending(assetId));refresh();}}
  }
  const selected=choice&&current?.generation===choice.generation?current.stages.find(s=>s.capability===choice.capability):null;
  const selectionValid=!!choice&&!!selected&&selected[choice.mode].allowed&&selected[choice.mode].supported&&(choice.mode!=='retry'||selected.latest?.stepId===choice.stepId);
  return <div className="recovery-content">
    <div className="button-row"><button className="button small-button" disabled={busy} onClick={refresh}>重新讀取</button></div>
    <h3>Processing 狀態</h3>
    {status.phase==='loading'&&<p role="status">讀取中…</p>}
    {status.phase==='error'&&<p className="muted" role="status">{status.error.message}（不開放重新處理）</p>}
    {status.phase==='success'&&!current&&<p>目前 Asset 版本已改變；請開啟最新版本。</p>}
    {current&&<><p className="small muted">版本 {current.revision} · Generation {current.generation} · {current.storage}{current.busy?' · 有處理工作進行中':''}</p>
      {current.blocked&&<p className="small muted">{current.blocked}</p>}
      <ul className="recovery-stages">{current.stages.map(s=><li key={s.capability}><strong>{name(s.capability)}</strong><span className="small">成果：{results[s.result]??s.result}{s.resultProfile?' · '+s.resultProfile:''}</span>
        <span className="small muted">最新執行：{s.latest?<><Link href={'/jobs/'+s.latest.jobId}>{s.latest.state}</Link> · {s.latest.attempt}/{s.latest.maxAttempts}{s.latest.errorCode?' · '+s.latest.errorCode:''}</>:'尚無執行紀錄'}</span>
        <div className="button-row">{(['retry','reprocess'] as const).map(mode=><button key={mode} type="button" className="button small-button" title={s[mode].reason??undefined} disabled={busy||!!unresolved||!s[mode].supported||!s[mode].allowed} onClick={()=>choose(s,mode)}>{mode==='retry'?'重試失敗階段':'重新處理'}</button>)}</div>
        {(!s.retry.allowed||!s.reprocess.allowed)&&<span className="small muted">{[s.retry.reason,s.reprocess.reason].filter((v,i,a)=>v&&a.indexOf(v)===i).join(' · ')}</span>}
      </li>)}</ul></>}
    {choice&&<div className="recovery-confirm"><p>確認{name(choice.capability)}{choice.mode==='retry'?'修復工作':'重新處理'}？影響階段：{selected?.[choice.mode].affected.map(name).join('、')||'以後端方案為準'}。既有有效結果不會先行刪除；外部 AI 請求仍須符合後端既有核准及預算政策。</p><div className="button-row"><button className="button primary" disabled={busy||!selectionValid} onClick={()=>void submit(choice)}>確認提交</button><button className="button" onClick={()=>setChoice(null)}>取消</button></div></div>}
    {unresolved&&<div className="recovery-confirm"><p>受理結果未知。保留原 Idempotency-Key；不建立不同識別碼的工作。</p><button className="button" disabled={busy} onClick={()=>void submit(unresolved)}>使用原識別碼查證／提交</button></div>}
    {message&&<p role="status">{message}</p>}{job&&<Link href={'/jobs/'+job}>查看已受理工作</Link>}
    <h3>Related Images</h3>
    {rel.phase==='loading'?<p>讀取中…</p>:rel.phase==='error'?<p className="muted">{rel.error.message}</p>:rel.data.revision!==revision?<p>舊版本不顯示目前版本的關聯。</p>:<><p className="small muted">{rel.data.state==='not_computed'?'尚未計算圖片指紋；可在 Processing 執行圖片關聯。':rel.data.state==='unavailable'?'關聯目前不可用。':'關聯為分析證據，不是重複檔案判定。'}</p>{rel.data.items.length===0?<p>目前沒有可見關聯。</p>:<ul className="recovery-stages">{rel.data.items.map(e=><li key={e.id}><Link href={'/asset/'+e.assetId+'?revision='+e.revision}>{relations[e.relation]??e.relation}</Link><span className="small muted">{e.direction} · {e.verdict} · {e.algorithm}</span></li>)}</ul>}<div className="button-row"><button className="button small-button" disabled={!relCursor} onClick={()=>setRelCursor(undefined)}>第一頁</button><button className="button small-button" disabled={!rel.data.next} onClick={()=>setRelCursor(rel.data.next??undefined)}>下一頁</button></div></>}
    <h3>Job History</h3>
    {history.phase==='loading'?<p>讀取中…</p>:history.phase==='error'?<p className="muted">{history.error.message}</p>:<><ul className="recovery-stages">{history.data.items.map(j=><li key={j.id}><Link href={'/jobs/'+j.id}>{j.plan}</Link><span className="small muted">{j.state} · {j.id}</span></li>)}</ul>{history.data.items.length===0&&<p>沒有此版本的工作紀錄。</p>}<div className="button-row"><button className="button small-button" disabled={!historyCursor} onClick={()=>setHistoryCursor(undefined)}>第一頁</button><button className="button small-button" disabled={!history.data.next} onClick={()=>setHistoryCursor(history.data.next??undefined)}>下一頁</button></div></>}
  </div>;
}
