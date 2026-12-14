import { CorrectionPanel } from './CorrectionPanel.tsx';
import type { KnowledgeCorrectionAPI } from './corrections.ts';
import { ProcessingIndicator,useProcessingSummary } from '../image-recovery/ui.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PostRef } from '../../core/contracts.ts';
import { safeError } from '../../core/errors.ts';
import { useRequest } from '../../shared/use-request.ts';
import { Loading, OfflineState, PageHeader } from '../../shared/ui/common.tsx';
import { Link } from '../../shared/navigation.tsx';
import { TransferApprovalControl } from './TransferApprovalControl.tsx';
import { refreshPlans } from './live.ts';
import type { LiveAnalysisRead, LiveEvidence, RefreshPlan } from './live.ts';
import { AnalysisWorkspace } from './AnalysisWorkspace.tsx';
import { DeletionControls, useDeletionRecords } from '../library/ui.ts';
import { deletionVisibility, type DeletionController } from '../library/index.ts';
import type { ViewerRatingMode } from '../image-viewer/index.ts';
import { ViewerBackLink } from '../image-viewer/ui.ts';

function RefreshControl({api,data,reload}:{api:LiveAnalysisRead;data:LiveEvidence;reload:()=>void}){
  const [plan,setPlan]=useState<RefreshPlan>('p2-semantic-v5-refresh'),[approved,setApproved]=useState(false),[busy,setBusy]=useState(false),[locked,setLocked]=useState(false),[message,setMessage]=useState(''),[jobId,setJobId]=useState<string|null>(null);
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>{pending.current?.abort();pending.current=null;},[]);
  const enabled=!!data.assetId&&data.revision===data.asset?.currentRevision&&data.asset?.revisions.some(r=>r.revision===data.revision&&r.storageState==='stored')&&data.approval.value===true;
  async function submit(){
    if(!data.assetId||data.revision===null||!enabled||!approved||locked||pending.current)return;
    const ctrl=new AbortController();pending.current=ctrl;setBusy(true);setApproved(false);setMessage('');const key=crypto.randomUUID();
    try{const result=await api.refresh(data.assetId,data.revision,plan,key,true,{signal:ctrl.signal});if(pending.current!==ctrl)return;setJobId(result.jobId);setMessage('後端已受理；請從任務頁確認完成，再重新讀取 Snapshot 與圖片詳情。');setLocked(true);}
    catch(e){if(pending.current===ctrl){const error=safeError(e);setMessage(error.message);if(['acceptance_unknown','unavailable','conflict'].includes(error.code))setLocked(true);}}
    finally{if(pending.current===ctrl){pending.current=null;setBusy(false);}}
  }
  return <section className="panel panel-body"><h3>Analysis Refresh</h3><p>外傳核准：{data.approval.value===true?'有效':data.approval.value===false?'未取得有效核准':'未確認'}</p>{data.approval.error&&<p className="small muted">{data.approval.error}</p>}
    <label>Refresh Plan<select value={plan} disabled={!enabled||busy||locked} onChange={e=>{const v=refreshPlans.find(p=>p===e.target.value);if(v)setPlan(v);setApproved(false);}}>{refreshPlans.map(p=><option key={p} value={p}>{p==='p2-content-rating-refresh-v2'?'NSFW 獨立重新分析 (v2)':p}</option>)}</select></label>
    <p className="muted small">v3：區域與比較；v4：語意及氛圍；v5：使用既有 Snapshot、Subject 與 Derivative，包含區域及融合表示。NSFW v2：重新執行獨立分級，重建 Snapshot 與已配置的快照向量，不重跑一般 Vision 或重新上傳。所有方案均由 Backend 決定可用性及前置條件。</p>
    <label className="checkbox-label"><input type="checkbox" disabled={!enabled||busy||locked} checked={approved} onChange={e=>setApproved(e.target.checked)}/>確認此 Asset 衍生資料可依現有授權送往 AI 上游。</label>
    <div className="button-row"><button className="button primary" disabled={!enabled||!approved||busy||locked} onClick={()=>void submit()}>提交 Refresh</button><button className="button" disabled={busy} onClick={reload}>重新讀取 Asset / Jobs</button></div>{message&&<p role="status">{message}</p>}{jobId&&<Link href={`/jobs/${jobId}`}>查看任務</Link>}{locked&&<p className="muted small">不會自動重送；若結果不確定，先核對此 Asset 的工作紀錄。</p>}
  </section>;
}
export function ProcessingAdvancedControls({api,id,revision}:{api:LiveAnalysisRead;id:string;revision:number}){
  const result=useRequest(useCallback((signal:AbortSignal)=>api.readAsset(id,revision,{signal}),[api,id,revision]));
  if(result.phase==='loading')return <Loading/>;
  if(result.phase==='error')return <OfflineState error={result.error} retry={result.refresh}/>;
  const data=result.data;
  if(data.assetId!==id||data.revision!==revision||data.asset?.currentRevision!==revision||data.asset.lifecycle!=='active')return <p>目前資產版本已變更或不可用，進階操作停用。</p>;
  return <div className="inspector-stack"><TransferApprovalControl api={api} data={data} reload={result.refresh}/><RefreshControl key={id+':'+revision} api={api} data={data} reload={result.refresh}/></div>;
}
function AnalysisContent({api,data,reload,full=false,deletion=null,ratingDisplay='show',corrections=null}:{api:LiveAnalysisRead;data:LiveEvidence;reload:()=>void;full?:boolean;deletion?:DeletionController|null;ratingDisplay?:ViewerRatingMode;corrections?:KnowledgeCorrectionAPI|null}){
  const records=useDeletionRecords(deletion);
  const asset=data.asset;
  const target=asset?.post&&data.revision===asset.currentRevision?{ref:asset.post,asset:{assetId:asset.id,contentRevision:String(data.revision),generation:String(asset.generation)}}:null;
  if(full&&deletionVisibility(records,asset?.post,asset?.id)!=='visible')return <DeletionControls controller={deletion} target={target}/>;
  return <AnalysisWorkspace data={data} full={full} ratingDisplay={ratingDisplay} management={<>
    {full&&<DeletionControls controller={deletion} target={target}/>}
    {full&&corrections&&asset&&data.revision===asset.currentRevision&&asset.lifecycle==='active'&&asset.revisions.some(r=>r.revision===data.revision&&r.lifecycle==='active'&&r.storageState==='stored')&&<CorrectionPanel key={asset.id+':'+asset.generation+':'+(data.snapshot?.id??'none')} api={corrections} target={{assetId:asset.id,revision:asset.currentRevision,generation:asset.generation,snapshotId:data.snapshot?.id??null}} reload={reload}/>}
  </>}/>;
}
export function LiveAnalysisPanel({api,post}:{api:LiveAnalysisRead;post:PostRef}){
  const {instanceId,postId}=post;
  const result=useRequest(useCallback((signal:AbortSignal)=>api.read({instanceId,postId},{signal}),[api,instanceId,postId]));
  return <section className="panel">{result.phase==='loading'?<Loading/>:result.phase==='error'?<OfflineState error={result.error} retry={result.refresh}/>:<AnalysisContent api={api} data={result.data} reload={result.refresh}/>}</section>;
}
export function AssetDetailPage({api,id,revision,deletion=null,ratingDisplay='show',corrections=null}:{api:LiveAnalysisRead;id:string;revision:number|null;deletion?:DeletionController|null;ratingDisplay?:ViewerRatingMode;corrections?:KnowledgeCorrectionAPI|null}){
  const result=useRequest(useCallback((signal:AbortSignal)=>api.readAsset(id,revision,{signal}),[api,id,revision]));
  const records=useDeletionRecords(deletion);
  const visible=result.phase==='success'&&deletionVisibility(records,result.data.asset?.post,result.data.asset?.id)==='visible';
  const processing=useProcessingSummary(result.data?.assetId??null,result.data?.revision??null,visible);
  return <><ViewerBackLink>返回圖庫</ViewerBackLink><PageHeader eyebrow="LIBRARY / ASSET" title={id} description="資產版本、技術屬性與 AI 證據。" action={<div className="button-row">{visible&&<ProcessingIndicator summary={processing} iconOnly/>}<button className="button" onClick={result.refresh}>重新讀取</button></div>}/>{visible&&<ProcessingIndicator summary={processing}/>}<section className="panel">{result.phase==='loading'?<Loading/>:result.phase==='error'?<OfflineState error={result.error} retry={result.refresh}/>:<AnalysisContent api={api} data={result.data} reload={result.refresh} full deletion={deletion} ratingDisplay={ratingDisplay} corrections={corrections}/>}</section></>;
}
