import { CorrectionPanel } from './CorrectionPanel.tsx';
import type { KnowledgeCorrectionAPI } from './corrections.ts';
import { ProcessingIndicator,useProcessingSummary } from '../image-recovery/ui.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AssetRef } from '../../core/contracts.ts';
import { safeError } from '../../core/errors.ts';
import { useRequest,useRefreshingRequest } from '../../shared/use-request.ts';
import { Badge,Loading, OfflineState, PageHeader } from '../../shared/ui/common.tsx';
import { Link } from '../../shared/navigation.tsx';
import { TransferApprovalControl } from './TransferApprovalControl.tsx';
import { refreshPlans } from './live.ts';
import type { LiveAnalysisRead, LiveEvidence, RefreshPlan } from './live.ts';
import { AnalysisWorkspace } from './AnalysisWorkspace.tsx';
import { ImageDetailImage } from '../../shared/ui/ImageAnnotation.tsx';
import { ImageDetail,ImageDetailPlaceholder,type ImageDetailTab } from '../../shared/ui/ImageDetail.tsx';
import { useRevealPending } from '../../shared/ui/coordinated-reveal.tsx';
import { CollapsibleSection } from '../../shared/ui/Information.tsx';
import { ContentRatingDetails } from '../../shared/ui/ContentRatingDetails.tsx';
import { DeletionControls, useDeletionRecords,LinkedPostTags,RelatedImageGallery } from '../library/ui.ts';
import { deletionVisibility, type DeletionController,type LibraryAPI } from '../library/index.ts';
import { viewerConcealed,type ReadAssetViewer,type ViewerRatingMode } from '../image-viewer/index.ts';
import { ViewerBackLink,useViewerRoute } from '../image-viewer/ui.ts';

function RefreshControl({api,data,reload,blocked=false,onBusyChange,onChanged}:{api:LiveAnalysisRead;data:LiveEvidence;reload:()=>void;blocked?:boolean;onBusyChange?:(busy:boolean)=>void;onChanged?:()=>void}){
  const [plan,setPlan]=useState<RefreshPlan>('p2-semantic-v5-refresh'),[approved,setApproved]=useState(false),[busy,setBusy]=useState(false),[locked,setLocked]=useState(false),[message,setMessage]=useState(''),[jobId,setJobId]=useState<string|null>(null);
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>{pending.current?.abort();pending.current=null;},[]);
  const enabled=!blocked&&!!data.assetId&&data.revision===data.asset?.currentRevision&&data.asset?.revisions.some(r=>r.revision===data.revision&&r.storageState==='stored')&&data.approval.value===true;
  async function submit(){
    if(!data.assetId||data.revision===null||!enabled||!approved||locked||pending.current)return;
    const ctrl=new AbortController();pending.current=ctrl;setBusy(true);onBusyChange?.(true);setApproved(false);setMessage('');const key=crypto.randomUUID();
    try{const result=await api.refresh(data.assetId,data.revision,plan,key,true,{signal:ctrl.signal});if(pending.current!==ctrl)return;setJobId(result.jobId);setMessage('後端已受理；請從任務頁確認完成，再重新讀取 Snapshot 與圖片詳情。');setLocked(true);}
    catch(e){if(pending.current===ctrl){const error=safeError(e);setMessage(error.message);if(['acceptance_unknown','unavailable','conflict'].includes(error.code))setLocked(true);}}
    finally{if(pending.current===ctrl){pending.current=null;setBusy(false);onBusyChange?.(false);onChanged?.();}}
  }
  return <section className="panel panel-body"><h3>Analysis Refresh</h3><p>外傳核准：{data.approval.value===true?'有效':data.approval.value===false?'未取得有效核准':'未確認'}</p>{data.approval.error&&<p className="small muted">{data.approval.error}</p>}
    <label>Refresh Plan<select value={plan} disabled={!enabled||busy||locked} onChange={e=>{const v=refreshPlans.find(p=>p===e.target.value);if(v)setPlan(v);setApproved(false);}}>{refreshPlans.map(p=><option key={p} value={p}>{p==='p2-content-rating-refresh-v2'?'NSFW 獨立重新分析 (v2)':p}</option>)}</select></label>
    <p className="muted small">v3：區域與比較；v4：語意及氛圍；v5：使用既有 Snapshot、Subject 與 Derivative，包含區域及融合表示。NSFW v2：重新執行獨立分級，重建 Snapshot 與已配置的快照向量，不重跑一般 Vision 或重新上傳。所有方案均由 Backend 決定可用性及前置條件。</p>
    <label className="checkbox-label"><input type="checkbox" disabled={!enabled||busy||locked} checked={approved} onChange={e=>setApproved(e.target.checked)}/>確認此 Asset 衍生資料可依現有授權送往 AI 上游。</label>
    <div className="button-row"><button className="button primary" disabled={!enabled||!approved||busy||locked} onClick={()=>void submit()}>提交 Refresh</button><button className="button" disabled={busy||blocked} onClick={reload}>重新讀取 Asset / Jobs</button></div>{message&&<p role="status">{message}</p>}{jobId&&<Link href={`/jobs/${jobId}`}>查看任務</Link>}{locked&&<p className="muted small">不會自動重送；若結果不確定，先核對此 Asset 的工作紀錄。</p>}
  </section>;
}
export function ProcessingAdvancedControls({api,id,revision,onBusyChange,onChanged}:{api:LiveAnalysisRead;id:string;revision:number;onBusyChange:(busy:boolean)=>void;onChanged:()=>void}){
  const [approvalBusy,setApprovalBusy]=useState(false),[refreshBusy,setRefreshBusy]=useState(false);
  useEffect(()=>{onBusyChange(approvalBusy||refreshBusy);},[approvalBusy,refreshBusy,onBusyChange]);
  const result=useRequest(useCallback((signal:AbortSignal)=>api.readAsset(id,revision,{signal},'advanced'),[api,id,revision]));
  if(result.phase==='loading')return <Loading/>;
  if(result.phase==='error')return <OfflineState error={result.error} retry={result.refresh}/>;
  const data=result.data;
  if(data.assetId!==id||data.revision!==revision||data.asset?.currentRevision!==revision||data.asset.lifecycle!=='active')return <p>目前資產版本已變更或不可用，進階操作停用。</p>;
  return <div className="inspector-stack"><TransferApprovalControl api={api} data={data} reload={result.refresh} blocked={refreshBusy} onBusyChange={setApprovalBusy} onChanged={onChanged}/><RefreshControl key={id+':'+revision} api={api} data={data} reload={result.refresh} blocked={approvalBusy} onBusyChange={setRefreshBusy} onChanged={onChanged}/></div>;
}
function CorrectionControls({data,corrections,reload}:{data:LiveEvidence;corrections:KnowledgeCorrectionAPI|null;reload:()=>void}){
  const asset=data.asset;
  if(!corrections||!asset||data.revision!==asset.currentRevision||asset.lifecycle!=='active'||!asset.revisions.some(r=>r.revision===data.revision&&r.lifecycle==='active'&&r.storageState==='stored'))return null;
  return <CollapsibleSection title="人工修正分析成果"><CorrectionPanel key={asset.id+':'+asset.generation+':'+(data.snapshot?.id??'none')} api={corrections} target={{assetId:asset.id,revision:asset.currentRevision,generation:asset.generation,snapshotId:data.snapshot?.id??null}} reload={reload}/></CollapsibleSection>;
}
export function LiveAnalysisPanel({api,asset,tab,ratingDisplay='show',corrections=null,readImage=null,deletion=null}:{api:LiveAnalysisRead;asset:AssetRef|null;tab:ImageDetailTab;ratingDisplay?:ViewerRatingMode;corrections?:KnowledgeCorrectionAPI|null;readImage?:ReadAssetViewer|null;deletion?:DeletionController|null}){
  const id=asset?.assetId??null,revision=asset?Number(asset.contentRevision):null;
  const result=useRefreshingRequest(useCallback((signal:AbortSignal)=>id&&revision!==null?api.readAsset(id,revision,{signal},'image'):Promise.resolve(null),[api,id,revision]));
  useRevealPending(!!id&&revision!==null&&result.checking);
  if(!id||revision===null)return tab==='evidence'?<p className="muted">尚未取得圖片分析資產。</p>:null;
  if(result.phase==='loading')return <Loading/>;
  if(result.phase==='error')return <OfflineState error={result.error} retry={result.refresh}/>;
  const data=result.data;
  if(!data||data.assetId!==id||data.revision!==revision)return <p>圖片版本尚未確認。</p>;
  if(data.asset?.lifecycle!=='active'||!data.asset.revisions.some(r=>r.revision===revision&&r.lifecycle==='active'))return <p>此資產版本目前不可用。</p>;
  return <div className="inspector-stack" aria-busy={result.checking} inert={result.checking}><p className="small muted" role="status" hidden={!result.checking}>正在重新確認分析資料…</p><AnalysisWorkspace api={api} data={data} tab={tab} nativePost ratingDisplay={ratingDisplay} relatedMedia={{readImage,ratingDisplay,deletion}}/><div hidden={tab!=='evidence'} inert={tab!=='evidence'}><CorrectionControls data={data} corrections={corrections} reload={result.refresh}/></div></div>;
}
export function AssetDetailPage({api,id,revision,deletion=null,ratingDisplay='show',corrections=null,library,readImage=null}:{api:LiveAnalysisRead;id:string;revision:number|null;deletion?:DeletionController|null;ratingDisplay?:ViewerRatingMode;corrections?:KnowledgeCorrectionAPI|null;library?:LibraryAPI;readImage?:ReadAssetViewer|null}){
  const [tab,setTab]=useState<ImageDetailTab>('overview');
  const [tagsVisited,setTagsVisited]=useState(false);
  const result=useRefreshingRequest(useCallback((signal:AbortSignal)=>api.readAsset(id,revision,{signal},'image'),[api,id,revision]));
  const records=useDeletionRecords(deletion),route=useViewerRoute();
  const data=result.phase==='success'?result.data:null,a=data?.asset??null,rev=data?.revision??null;
  const current=!!a&&rev===a.currentRevision;
  const visible=!!a&&deletionVisibility(records,a.post,a.id)==='visible'&&a.lifecycle==='active';
  const concealed=!visible||viewerConcealed({rating:data?.snapshot?.content?.nsfw??null,requireRating:true},ratingDisplay);
  const processing=useProcessingSummary(data?.assetId??null,rev,visible&&route.active);
  const indicatorProps=route.openDetail?{onOpen:route.openDetail}:{};
  const target=a?.post&&current?{ref:a.post,asset:{assetId:a.id,contentRevision:String(rev),generation:String(a.generation)}}:null;
  return <><div className="image-workspace-toolbar"><ViewerBackLink>返回圖庫</ViewerBackLink><span className="workspace-refresh-status small muted" role="status">{result.checking?'更新中…':''}</span><button type="button" className="button small-button" disabled={result.checking} onClick={result.refresh}>重新讀取</button></div>
    {result.phase==='loading'?<ImageDetailPlaceholder/>:result.phase==='error'?<><PageHeader eyebrow="LIBRARY / ASSET" title={`Image ${id.slice(0,8)}`} description={id}/><OfflineState error={result.error} retry={result.refresh}/></>:data&&a&&rev!==null&&(!visible?<><PageHeader eyebrow="LIBRARY / ASSET" title={a.post?'#'+a.post.postId:'Image '+id.slice(0,8)} description={a.post?.instanceId??a.id}/><div inert={result.checking}><DeletionControls controller={deletion} target={target}/></div></>:<ImageDetail key={a.id+':'+rev} tab={tab} pending={processing.checking} checking={result.checking} identity={<div className="image-inspector-identity"><h1>{a.post?'#'+a.post.postId:'Image '+id.slice(0,8)}</h1><span className="muted small">{a.post?.instanceId??a.id}</span></div>} onTab={next=>{setTab(next);if(next==='tags')setTagsVisited(true);}}
      media={<>{!current?<p>歷史版本不顯示目前媒體。</p>:concealed?<p>依內容分級偏好遮蔽圖片。</p>:<ImageDetailImage src={a.media.sample??a.media.preview??a.media.original??null} originalSrc={a.media.original??null} previewSrc={a.media.preview??null} alt="目前授權資產"/>}
      </>}
      summary={<><div className="inspector-heading"><Badge>{current?'目前版本':'歷史版本'}</Badge><span className="small muted">Revision {rev}</span></div><ProcessingIndicator summary={processing} {...indicatorProps}/></>}>
      {tab==='tags'&&<ContentRatingDetails summary={data.snapshot?.content?.nsfw}/>}
      {tab==='related'&&<><Link className="button small-button" href={'/search?asset='+a.id+'&revision='+rev}>搜尋相似圖片</Link><RelatedImageGallery key={a.id+':'+rev} assetId={a.id} revision={rev} readImage={readImage} ratingDisplay={ratingDisplay} deletion={deletion}/></>}
      {tagsVisited&&current&&a.post&&library&&<div className="inspector-stack" hidden={tab!=='tags'} inert={tab!=='tags'}><LinkedPostTags key={a.id+':'+rev} api={library} refId={a.post} assetId={a.id} revision={rev} deletion={deletion}/></div>}
      {concealed&&(tab==='subjects'||tab==='related')?<p className="muted">依內容分級偏好遮蔽圖片區域。</p>:<AnalysisWorkspace api={api} data={data} tab={tab} nativePost={tab==='tags'&&current&&!!a.post&&!!library} ratingDisplay={ratingDisplay} relatedMedia={{readImage,ratingDisplay,deletion}}/>}
      <div hidden={tab!=='evidence'||concealed} inert={tab!=='evidence'||concealed}>{!concealed&&<CorrectionControls data={data} corrections={corrections} reload={result.refresh}/>}</div>
      <div hidden={tab!=='evidence'} inert={tab!=='evidence'}><CollapsibleSection title="圖片管理"><DeletionControls controller={deletion} target={target}/></CollapsibleSection></div>
    </ImageDetail>)}
  </>;
}
