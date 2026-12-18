import { useState } from 'react';
import { Link } from '../../shared/navigation.tsx';
import { useExplicitRead } from '../../shared/ui/useExplicitRead.ts';
import { useConfirmedMutation } from '../../shared/ui/useConfirmedMutation.ts';
import type { OperationsMaintenanceAPI,LifecycleOverview,AssetLifecycle,ScanReport } from './maintenance.ts';
import type { OperationsAPI } from './operations.ts';
const validId=(id:string)=>/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
export function LifecyclePanel({api,operations}:{api:OperationsMaintenanceAPI;operations:OperationsAPI}) {
  const overview=useExplicitRead<{data:LifecycleOverview;writable:boolean}>(),asset=useExplicitRead<AssetLifecycle>(),mutation=useConfirmedMutation<ScanReport>();
  const [id,setId]=useState(''),[confirmed,setConfirmed]=useState(false);
  const data=overview.state.phase==='ready'?overview.state.data:null;
  const detail=asset.state.phase==='ready'?asset.state.data:null;
  const disabled=mutation.busy||mutation.locked;
  function reload(){setConfirmed(false);void overview.load(async ctx=>({data:await api.readLifecycle(ctx),writable:await operations.readAdminWrites(ctx)}));}
  return <section className="panel panel-body"><h2>Lifecycle / Watchdog</h2><p>完整性觀測與刪除意圖。Watchdog 不向 Booru 寫入，但可能更新完整性狀態及使已確認刪除的衍生資料失效。</p>
    <button type="button" className="button" disabled={mutation.busy||overview.state.phase==='loading'} onClick={reload}>讀取 Lifecycle 狀態</button>
    {overview.state.phase==='error'&&<p role="alert">{overview.state.message}</p>}
    {data&&<><p>隔離 {data.data.quarantined} · 待處理意圖 {data.data.openIntents}</p><ul>{data.data.counts.map(v=><li key={v.key}>{v.key}: {v.count}</li>)}</ul>
      <h3>近期掃描</h3><ul>{data.data.scans.map(s=><li key={s.id}>{s.state} · {s.checked} checked · {s.transitions} transitions · {s.startedAt}{s.error?' · '+s.error:''}</li>)}</ul>
      <label><input type="checkbox" checked={confirmed} disabled={disabled||!data.writable} onChange={e=>setConfirmed(e.target.checked)}/>確認執行一次有限 Watchdog Scan</label>
      <button type="button" className="button primary" disabled={disabled||!data.writable||!confirmed} onClick={()=>{setConfirmed(false);void mutation.submit(true,async ctx=>{const result=await api.scan(ctx);if(!ctx.signal?.aborted)reload();return result;});}}>執行掃描</button>
      {!data.writable&&<p>本機管理寫入未開放。</p>}</>}
    {mutation.message&&<p role="status">{mutation.message}</p>}{mutation.result&&<p>Scan {mutation.result.id} · {mutation.result.state} · checked {mutation.result.checked} · transitions {mutation.result.transitions} · deletions {mutation.result.deletions}</p>}
    <h3>資產完整性詳情</h3><form onSubmit={e=>{e.preventDefault();if(validId(id.trim()))void asset.load(ctx=>api.readAssetLifecycle(id.trim().toLowerCase(),ctx));}}><label>Asset UUID<input maxLength={36} value={id} onChange={e=>{setId(e.target.value);asset.clear();}}/></label><button type="submit" className="button" disabled={!validId(id.trim())||asset.state.phase==='loading'}>讀取資產</button></form>
    {asset.state.phase==='error'&&<p role="alert">{asset.state.message}</p>}
    {detail&&<><p><Link href={'/asset/'+detail.id+'?revision='+detail.revision}>{detail.id}</Link> · rev {detail.revision} · generation {detail.generation}</p><p>{detail.lifecycle} · {detail.status}{detail.quarantined?' · 隔離':''} · 最近驗證 {detail.lastVerifiedAt??'未確認'}</p>{detail.candidateStatus&&<p>候選狀態 {detail.candidateStatus} · {detail.candidateCount} 次</p>}{detail.openIntent&&<p>開放刪除意圖 {detail.openIntent.id} · {detail.openIntent.createdAt} · {detail.openIntent.reason}</p>}<h4>觀測</h4><ul>{detail.observations.map((o,i)=><li key={o.scanId+':'+i}>{o.kind} · {o.observedAt}</li>)}</ul><h4>事件</h4><ul>{detail.events.map((ev,i)=><li key={i}>{ev.from??'—'} → {ev.to} · {ev.reason} · {ev.createdAt}</li>)}</ul></>}
  </section>;
}
