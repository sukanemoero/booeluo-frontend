import { useRevealPending } from '../../shared/ui/coordinated-reveal.tsx';
import { MotionImage } from '../../shared/ui/MotionImage.tsx';
import { useThumbnailSource } from '../../shared/ui/ThumbnailImage.tsx';
import { compareRelationshipScores,relationshipWithinLimit,type RelationshipScore } from '../../core/relationship-score.ts';
import { useCallback,useEffect,useMemo,useRef,useState,type ReactNode,type MouseEvent } from 'react';
import { Link } from '../../shared/navigation.tsx';
import { useRequest,useRefreshingRequest } from '../../shared/use-request.ts';
import { safeError } from '../../core/errors.ts';
import { PageHeader,Badge } from '../../shared/ui/common.tsx';
import { useRecovery } from './context.tsx';
import { checkIntent,isCurrent,makeIntent,processingHref,repairStages,hasJobIssues,processingLabels,summarizeProcessing } from './model.ts';
import { runRepairBatch,type BatchUpdate } from './batch.ts';
import { ProfileApplyPicker } from './ProfileApplyPicker.tsx';
import type { RecoveryAPI,RecoveryIntent,ProcessingStage } from './live.ts';
import type { Job } from '../jobs/index.ts';
import { JobProgressBar } from '../../shared/ui/JobProgressBar.tsx';
import { SideDrawer } from '../../shared/ui/SideDrawer.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import { viewerConcealed,type ReadAssetViewer,type ViewerRatingMode } from '../image-viewer/index.ts';
import './panel.css';

const names:Record<string,string>={image_relationships:'圖片關聯',attributes:'影像屬性',ingestion:'入庫',security:'安全檢查',vision:'視覺分析',content_rating:'內容分級',embed_image:'影像向量',embed_semantic:'語意向量',embed_affective:'氛圍向量',embed_subject:'主體向量',embed_enriched:'融合向量',region_detect:'區域偵測',embed_region:'區域向量',compare_select:'比較候選',snapshot:'語意快照'};
const states:Record<string,string>={failed:'失敗',succeeded:'完成',pending:'等待安排',queued:'排隊中',running:'執行中',retry_wait:'等待重試',canceled:'已取消',cancel_requested:'取消確認中',superseded:'已取代'};
const relations:Record<string,string>={PIXEL_EQUIVALENT:'像素相同',METADATA_VARIANT_OF:'Metadata 變體',FORMAT_VARIANT_OF:'格式變體',RESOLUTION_VARIANT_OF:'解析度變體',COMPRESSION_VARIANT_OF:'壓縮變體',CROP_OF:'裁切候選',SIMILAR_VISUAL:'視覺相似'};
const name=(s:string)=>names[s]??s;
const state=(s:string)=>states[s]??s;
const results:Record<string,string>={available:'有效成果可用',missing:'未有有效成果',unknown:'成果未確認',unavailable:'目前不可用'};
const issue=(s:ProcessingStage)=>s.latest?.state==='failed'||s.latest?.state==='retry_wait'||s.result==='missing'||s.result==='unavailable';
const repairKey=(intent:RecoveryIntent)=>intent.key;
type Scope={assetId:string;revision:number;sourceJob?:Job;disabled?:boolean;onBusyChange?:(busy:boolean)=>void;onChanged?:()=>void;onOpenJob?:(id:string)=>void};
type DrawerRender=(job:Job,onBusyChange:(busy:boolean)=>void,onChanged:()=>void)=>ReactNode;
type AdvancedRender=(onBusyChange:(busy:boolean)=>void,onChanged:()=>void)=>ReactNode;
type WorkspaceProps={assetId:string;revision:number;back?:ReactNode;advanced?:ReactNode;renderAdvanced?:AdvancedRender;renderJob?:DrawerRender;readImage?:ReadAssetViewer|null;ratingDisplay?:ViewerRatingMode;locallyBlocked?:boolean};
type HistoryPage=Awaited<ReturnType<RecoveryAPI['history']>>;
const activeStates=new Set(['pending','queued','running','retry_wait','cancel_requested']);
function jobLink(id:string){return '/jobs/'+encodeURIComponent(id);}
function openLink(event:MouseEvent<HTMLAnchorElement>,open:(()=>void)|undefined){
  if(!open||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  event.preventDefault();open();
}
function useProcessingRead(api:RecoveryAPI,assetId:string){
  return useRefreshingRequest(useCallback((signal:AbortSignal)=>api.processing(assetId,{signal}),[api,assetId]));
}
function useOverview(api:RecoveryAPI,assetId:string,revision:number,reload:number,poll:boolean){
  const [value,setValue]=useState<{page:HistoryPage|null;job:Job|null;error:string|null;detailError:string|null;checking:boolean}>({page:null,job:null,error:null,detailError:null,checking:true});
  useEffect(()=>{
    const ctrl=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
    async function read(){
      if(ctrl.signal.aborted)return;
      setValue(old=>({...old,checking:true}));
      let current:Job|null=null;
      try{
        const page=await api.history(assetId,revision,undefined,{signal:ctrl.signal});
        const first=page.items[0];let detailError:string|null=null;
        if(first){
          try{const detail=await api.job(first.id,{signal:ctrl.signal});if(detail.id!==first.id||detail.assetId!==assetId||detail.revision!==revision||detail.plan!==first.plan||Number(detail.cursor)<Number(first.cursor))throw Error('Job 識別或快照不符');current=detail;}
          catch(error){detailError=safeError(error).message;}
        }
        if(!ctrl.signal.aborted)setValue({page,job:current,error:null,detailError,checking:false});
      }catch(error){if(!ctrl.signal.aborted)setValue({page:null,job:null,error:safeError(error).message,detailError:null,checking:false});}
      if(!ctrl.signal.aborted&&(poll||current&&activeStates.has(current.state)))timer=setTimeout(()=>void read(),5000);
    }
    void read();return()=>{ctrl.abort();if(timer!==undefined)clearTimeout(timer);};
  },[api,assetId,revision,reload,poll]);
  return value;
}
export function ProcessingWorkspace(props:WorkspaceProps){
  const {api,enabled}=useRecovery();
  if(!api||!enabled)return <div className="operations-workspace">{props.back??<Link href="/jobs">返回 Processing</Link>}<p role="status">尚未取得 Processing API 或模組未啟用。</p></div>;
  return <ConnectedWorkspace key={props.assetId+':'+props.revision} {...props} api={api}/>;
}
function ConnectedWorkspace({api,assetId,revision,back,advanced,renderAdvanced,renderJob,readImage=null,ratingDisplay='show',locallyBlocked=false}:WorkspaceProps&{api:RecoveryAPI}){
  const [tab,setTab]=useState<'stages'|'history'>('stages');
  const [historyVisited,setHistoryVisited]=useState(false),[advancedOpen,setAdvancedOpen]=useState(false),[advancedVisited,setAdvancedVisited]=useState(false);
  const [repairBusy,setRepairBusy]=useState(false),[advancedBusy,setAdvancedBusy]=useState(false),[drawerBusy,setDrawerBusy]=useState(false);
  const [reload,setReload]=useState(0),[drawer,setDrawer]=useState<Job|null>(null);
  const status=useProcessingRead(api,assetId);
  const current=status.phase==='success'&&isCurrent(status.data,assetId,revision)?status.data:null;
  const backendBusy=!!current?.busy;
  const overview=useOverview(api,assetId,revision,reload,backendBusy||repairBusy);
  const refresh=useCallback(()=>{status.refresh();setReload(n=>n+1);},[status.refresh]);
  const refreshHistory=useCallback(()=>setReload(n=>n+1),[]);
  // Mutation admission (blocked_reason) is not a media permission. A
  // separate current-revision asset read must authorize the thumbnail.
  const previewAllowed=!locallyBlocked&&!!current&&current.storage==='stored';
  const imageKey=assetId+':'+revision;
  const imageRead=useRefreshingRequest(useCallback(async(signal:AbortSignal)=>{
    if(!readImage||!previewAllowed)return null;
    const image=await readImage(assetId,revision,imageKey,signal);
    return image.key===imageKey&&image.asset?.assetId===assetId&&image.asset.contentRevision===String(revision)?image:null;
  },[readImage,previewAllowed,assetId,revision,imageKey]));
  const lastMediaCheck=useRef<typeof current>(null);
  useEffect(()=>{
    const previous=lastMediaCheck.current;
    lastMediaCheck.current=previewAllowed?current:null;
    // Refresh media authorization on a new confirmed status, without dropping
    // the same-revision preview during the check. A failed read clears it.
    if(previewAllowed&&previous&&current&&previous!==current)imageRead.refresh();
  },[current,previewAllowed,imageRead.refresh]);
  const image=previewAllowed&&imageRead.phase==='success'?imageRead.data:null;
  const concealed=!!image&&viewerConcealed(image,ratingDisplay);
  const {src:preview,onError:previewError}=useThumbnailSource(concealed?[]:[image?.preview,image?.sample],image,imageKey);
  const [openError,setOpenError]=useState(''),[openingJob,setOpeningJob]=useState(false);
  const opening=useRef<AbortController|null>(null);
  useEffect(()=>()=>opening.current?.abort(),[]);
  const blocked=locallyBlocked||repairBusy||advancedBusy||drawerBusy||openingJob;
  async function openJob(id:string){
    if(!renderJob||blocked||advancedOpen||opening.current)return;
    const known=overview.page?.items.find(j=>j.id===id)??(overview.job?.id===id?overview.job:null);
    if(known){setDrawer(known);return;}
    const ctrl=new AbortController();opening.current=ctrl;setOpeningJob(true);setOpenError('');
    try{const detail=await api.job(id,{signal:ctrl.signal});if(detail.assetId!==assetId||detail.revision!==revision||detail.id!==id)throw Error('工作不屬於此圖片版本');if(!ctrl.signal.aborted)setDrawer(detail);}
    catch(error){if(!ctrl.signal.aborted)setOpenError(safeError(error).message);}
    finally{if(opening.current===ctrl){opening.current=null;if(!ctrl.signal.aborted)setOpeningJob(false);}}
  }
  const open=renderJob?(id:string)=>void openJob(id):undefined;
  const latest=overview.job;
  const summary=summarizeProcessing(current,assetId,revision);
  const title=image?.title??(latest?.post?'#'+latest.post.postId:'圖片處理');
  return <div className="operations-workspace processing-workspace">
    {back??<Link className="text-link" href="/jobs">返回 Processing</Link>}
    <PageHeader eyebrow="PROCESSING / IMAGE" title={locallyBlocked?'圖片處理':title} description={'Revision '+revision+' · '+assetId.slice(0,8)} action={<div className="button-row">
      <button type="button" className="button small-button" disabled={blocked||status.checking} onClick={refresh}><Icon name="refresh"/>重新讀取</button>
      {!locallyBlocked&&<Link className="button small-button" href={'/asset/'+encodeURIComponent(assetId)+'?revision='+revision}>查看圖片</Link>}
      {(renderAdvanced||advanced)&&<button type="button" className="button small-button" aria-expanded={advancedOpen} disabled={blocked||status.checking||!!drawer||!!api.pending(assetId)} onClick={()=>{setAdvancedVisited(true);setAdvancedOpen(v=>!v);}}>⋯ 進階操作</button>}
    </div>}/>
    {locallyBlocked?<p role="status">圖片處於刪除或待查證狀態；處理操作已停用。</p>:<>
      <section className="processing-overview panel panel-body">
        <div className="processing-overview-top">
          <div className="thumbnail-frame processing-thumb" data-testid="processing-thumbnail" title={concealed?'圖片已遮蔽':preview?'已查證的縮圖':'縮圖未確認'}>
            {preview?<MotionImage src={preview} alt={image?.title??'圖片縮圖'} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={previewError}/>:<Icon name="image"/>}
          </div>
          <div className="processing-overview-main"><strong>{processingLabels[summary]}</strong><span className="small muted">原圖儲存：{current?.storage==='stored'?'已儲存':current?.storage??'尚未確認'}{status.phase==='success'&&!current?' · 歷史版本':''}</span><span className="small muted processing-refresh-status" role="status">{status.checking?'正在更新狀態…':status.phase==='error'?'狀態未確認':'最近確認狀態'}</span></div>
          {latest&&<Link className="text-link small" href={jobLink(latest.id)} onClick={e=>openLink(e,open?()=>open(latest.id):undefined)}>查看最近工作 <Icon name="chevron"/></Link>}
        </div>
        {overview.error?<p role="status">工作紀錄未取得：{overview.error}</p>:overview.detailError?<p role="status">最近工作步驟未確認：{overview.detailError}</p>:latest?<><div className="processing-job-caption"><span className="small muted">最近取得的工作 · {latest.plan}</span><Badge tone={hasJobIssues(latest)?'warning':latest.state==='succeeded'?'good':'neutral'}>{latest.state==='succeeded'&&hasJobIssues(latest)?'部分完成':state(latest.state)}</Badge></div><JobProgressBar progress={latest.progress} stale={overview.checking}/></>:<p className="small muted">{overview.checking?'讀取工作紀錄…':'此版本尚無工作紀錄。'}</p>}
      </section>
      {advancedVisited&&<section className="panel panel-body processing-advanced" hidden={!advancedOpen} inert={!advancedOpen}>{renderAdvanced?renderAdvanced(setAdvancedBusy,refresh):advanced}<p className="small muted">單能力重新處理位於處理階段的詳細選單。</p></section>}
      <nav className="inspector-tabs" aria-label="Processing 分頁">
        <button type="button" aria-pressed={tab==='stages'} disabled={advancedBusy} onClick={()=>setTab('stages')}>處理狀態</button>
        <button type="button" aria-pressed={tab==='history'} disabled={repairBusy||advancedBusy} onClick={()=>{setHistoryVisited(true);setTab('history');}}>工作紀錄</button>
      </nav>
      {openError&&<p role="alert">{openError}</p>}{openingJob&&<p role="status">讀取工作…</p>}
      <section hidden={tab!=='stages'} inert={tab!=='stages'} className="panel panel-body"><RecoveryBody api={api} assetId={assetId} revision={revision} status={status} disabled={advancedOpen||!!drawer||openingJob} onBusyChange={setRepairBusy} onChanged={refreshHistory} {...(open?{onOpenJob:open}:{})}/></section>
      {historyVisited&&<section hidden={tab!=='history'} inert={tab!=='history'} className="panel panel-body"><JobHistory api={api} assetId={assetId} revision={revision} first={overview.page} loading={overview.checking} error={overview.error} {...(open?{onOpenJob:open}:{})}/></section>}
      {drawer&&renderJob&&<SideDrawer title="工作詳情" href={jobLink(drawer.id)} busy={drawerBusy} onClose={()=>{setDrawer(null);refresh();}}>{renderJob(drawer,setDrawerBusy,refresh)}</SideDrawer>}
    </>}
  </div>;
}
export function StepRepairPanel(props:Scope){
  const {api,enabled}=useRecovery();
  return <section className="job-repair-section" aria-label="失敗階段修復">{api&&enabled?<StandaloneRecovery key={props.assetId+':'+props.revision+':'+props.sourceJob?.id} api={api} {...props}/>:<p>階段重試不可用：尚未確認 Processing API。</p>}</section>;
}
function StandaloneRecovery({api,...props}:{api:RecoveryAPI}&Scope){
  const status=useProcessingRead(api,props.assetId);
  return <RecoveryBody api={api} {...props} status={status}/>;
}
function RecoveryBody({api,assetId,revision,sourceJob,disabled=false,onBusyChange,onChanged,onOpenJob,status}:{api:RecoveryAPI;status:ReturnType<typeof useProcessingRead>}&Scope){
  const current=status.phase==='success'&&isCurrent(status.data,assetId,revision)?status.data:null;
  const [choice,setChoice]=useState<readonly RecoveryIntent[]|null>(null);
  const [message,setMessage]=useState(''),[job,setJob]=useState<string|null>(null),[busy,setBusy]=useState(false);
  const [updates,setUpdates]=useState<BatchUpdate[]>([]);
  const [unresolved,setUnresolved]=useState<RecoveryIntent|null>(()=>api.pending(assetId));
  useEffect(()=>{if(!busy)setUnresolved(api.pending(assetId));},[api,assetId,status.phase,status.checking,busy]);
  const running=useRef<AbortController|null>(null);
  const live=useRef(true);
  useEffect(()=>{live.current=true;return()=>{live.current=false;running.current?.abort();};},[]);
  const refresh=status.refresh;
  const refreshAll=()=>{refresh();onChanged?.();};
  useEffect(()=>{if(!current?.busy||busy||status.checking)return;const timer=window.setTimeout(refresh,6000);return()=>window.clearTimeout(timer);},[current,busy,status.checking,refresh]);
  const allowed=!status.checking&&!!current&&!current.busy&&!current.blocked&&current.storage==='stored'&&!busy&&!disabled&&!unresolved;
  const candidates=current?repairStages(current,sourceJob?.id):[];
  const visibleStages=current?(sourceJob?current.stages.filter(s=>s.latest?.jobId===sourceJob.id&&s.latest.state==='failed'):current.stages):[];
  const historical=sourceJob?.steps?.filter(s=>s.state==='failed'&&!visibleStages.some(stage=>stage.latest?.stepId===s.id))??[];
  const select=(stage:ProcessingStage,mode:'retry'|'reprocess')=>{
    if(!current||!allowed||running.current||api.pending(assetId))return;
    const intent=makeIntent(current,stage,mode,crypto.randomUUID());if(intent)setChoice([intent]);
  };
  function selectBatch(){
    if(!current||!allowed||running.current||api.pending(assetId))return;
    const intents=candidates.flatMap(s=>{const i=makeIntent(current,s,'retry',crypto.randomUUID());return i?[i]:[];});
    if(intents.length)setChoice(intents);
  }
  async function execute(intents:readonly RecoveryIntent[],replay=false){
    if(running.current||disabled||status.checking||!intents.length||(!replay&&(!allowed||api.pending(assetId))))return;
    if(replay&&(intents[0]?.revision!==revision||intents[0]?.assetId!==assetId||sourceJob&&intents[0]?.jobId!==sourceJob.id))return;
    const ctrl=new AbortController();running.current=ctrl;setBusy(true);onBusyChange?.(true);setChoice(null);setMessage('');setJob(null);setUpdates([]);
    try{
      if(intents.length===1){
        const intent=intents[0]!;
        if(!replay){
          const fresh=await api.processing(assetId,{signal:ctrl.signal});
          if(ctrl.signal.aborted)return;
          const reason=checkIntent(fresh,intent);if(reason){setMessage(reason);return;}
        }
        const result=await api.submit(intent);
        if(live.current&&!ctrl.signal.aborted){setJob(result.id);setMessage('工作已受理，並非處理完成。');onChanged?.();}
      }else{
        await runRepairBatch(intents,{
          read:()=>api.processing(assetId,{signal:ctrl.signal}),
          submit:api.submit,job:id=>api.job(id,{signal:ctrl.signal}),pending:()=>!!api.pending(assetId),
          pause:()=>new Promise<void>(resolve=>window.setTimeout(resolve,2000)),
        },ctrl.signal,update=>{setUpdates(old=>[...old.filter(u=>u.intent.key!==update.intent.key),update]);if(update.state==='accepted'||update.state==='succeeded')onChanged?.();});
        if(live.current&&!ctrl.signal.aborted)setMessage('批次流程已停止或完成。未列為已受理的項目沒有自動重送；請核對最新狀態。');
      }
    }catch(e){if(live.current)setMessage(safeError(e).message);}
    finally{if(running.current===ctrl){running.current=null;if(live.current){setBusy(false);onBusyChange?.(false);setUnresolved(api.pending(assetId));refreshAll();}}}
  }
  const selectionValid=!!choice&&!!current&&allowed&&choice.every(i=>checkIntent(current,i)===null);
  const confirmation=choice&&<div className="recovery-confirm" role="group" aria-label="確認階段操作"><strong>{choice.length>1?'確認依序批次重試':'確認'+(choice[0]!.mode==='retry'?'修復':'重新處理')}</strong>
      <p>{choice.map(i=>name(i.capability)).join('、')}</p>
      {choice[0]?.coreProfile&&<p>Profile：{choice[0].coreProfile.name} · Revision {choice[0].coreProfile.revisionId}。實際執行計畫由後端依固定版本編譯。</p>}
      <p className="small">影響階段：{[...new Set(choice.flatMap(i=>current?.stages.find(s=>s.capability===i.capability)?.[i.mode].affected??[]))].map(name).join('、')||'以後端方案為準'}。不會先刪除有效成果；可能產生 AI 費用，仍受外傳授權與預算限制。批次逐項等待、重新查證資格，遇到失敗或未知停止。</p>
      <div className="button-row"><button type="button" className="button primary" disabled={!selectionValid} onClick={()=>void execute(choice)}>確認提交</button><button type="button" className="button" onClick={()=>setChoice(null)}>取消</button></div>
    </div>;
  function row(s:ProcessingStage){
    const canRetry=!!s.latest&&s.latest.state==='failed';
    const mode=canRetry?'retry':'reprocess';
    const action=s[mode];
    return <li key={s.capability} className="processing-stage-row" data-issue={issue(s)} data-state={s.latest?.state??'unknown'}>
      <Icon name={s.latest?.state==='failed'?'alert':s.latest?.state==='succeeded'?'check':s.latest?.state==='running'?'refresh':'clock'} className="processing-stage-icon"/>
      <div className="processing-stage-main"><strong>{name(s.capability)}</strong><span className="small muted">{s.latest?state(s.latest.state):'尚無執行紀錄'} · {results[s.result]??s.result}</span></div>
      <div className="processing-stage-actions">
        {canRetry&&<button type="button" className="button small-button" title={action.reason??undefined} disabled={!allowed||!action.supported||!action.allowed} onClick={()=>select(s,mode)}>重試</button>}
        <details className="processing-stage-details"><summary>詳細</summary>
          {s.latest&&<p><Link href={jobLink(s.latest.jobId)} onClick={e=>openLink(e,onOpenJob?()=>onOpenJob(s.latest!.jobId):undefined)}>來源工作</Link> · Attempt {s.latest.attempt}/{s.latest.maxAttempts}{s.latest.errorCode?' · '+s.latest.errorCode:''}</p>}
          {s.resultProfile&&<p>Profile: {s.resultProfile}</p>}
          {action.reason&&<p>{action.reason}</p>}
          {!sourceJob&&<button type="button" className="button small-button" title={s.reprocess.reason??undefined} disabled={!allowed||!s.reprocess.allowed||!s.reprocess.supported} onClick={()=>select(s,'reprocess')}>以目前設定重新處理</button>}
        </details>
      </div>
      {issue(s)&&(!action.supported||!action.allowed)&&<span className="small muted processing-stage-reason">{action.reason??'後端未開放此操作'}</span>}
      {choice?.length===1&&!choice[0]?.coreProfile&&choice[0]?.capability===s.capability&&confirmation}
    </li>;
  }
  return <div className="recovery-content">
    <div className="processing-section-heading"><h2>{sourceJob?'失敗階段修復':'待處理問題'}{current?' ('+visibleStages.filter(issue).length+')':''}</h2><div className="button-row">
      {sourceJob&&<button type="button" className="button small-button" disabled={busy||status.checking} onClick={refreshAll}>重新讀取</button>}
      <button type="button" className="button small-button" disabled={!allowed||candidates.length===0} onClick={selectBatch}>批次重試{candidates.length?' ('+candidates.length+')':''}</button>
    </div></div>
    {!sourceJob&&current?.coreProfileApply&&<ProfileApplyPicker api={api} current={current} allowed={allowed&&!choice} onSelect={intent=>setChoice([intent])} label={name}/>}
    {choice&&(!!choice[0]?.coreProfile||choice.length>1||!visibleStages.some(s=>s.capability===choice[0]?.capability))&&confirmation}
    {status.phase==='loading'&&<p role="status">讀取處理狀態…</p>}
    {current&&<p className="small muted processing-refresh-status" role="status">{status.checking?'重新確認中；以下為最近取得的狀態，暫停提交。':'已取得目前處理狀態。'}</p>}
    {status.phase==='error'&&<p role="status">{status.error.message}（重試資格未確認）</p>}
    {status.phase==='success'&&!current&&<p>圖片 Revision 已變更，歷史版本不可直接重試。</p>}
    {current&&<>
      {current.blocked&&<p className="small muted">{current.blocked}</p>}
      {current.busy&&<p role="status">此圖片有工作進行中；待後端完成後才能重試其他階段。</p>}
      {visibleStages.filter(issue).length>0?<ul className="processing-stage-list">{visibleStages.filter(issue).map(row)}</ul>:<p>沒有回報目前需要處理的異常階段。</p>}
      {!sourceJob&&visibleStages.some(s=>!issue(s))&&<details className="processing-other-stages"><summary>其他階段（{visibleStages.filter(s=>!issue(s)).length}）</summary><ul className="processing-stage-list">{visibleStages.filter(s=>!issue(s)).map(row)}</ul></details>}
    </>}
    {historical.length>0&&<details><summary>原工作其餘失敗階段（{historical.length}，無已確認的修復資格）</summary><ul>{historical.map((s,i)=><li key={s.id??i}>{name(s.name)} · {s.errorCode??'失敗'} <button type="button" className="button small-button" disabled>重試</button></li>)}</ul><p className="small muted">目前狀態未將此原始 Step 宣告為可修復來源；不可推測或重跑歷史版本。</p></details>}
    {sourceJob&&!disabled&&<Link className="text-link" href={processingHref(assetId,revision)}>查看此圖片的所有處理階段與歷史</Link>}
    {busy&&<p role="status">正在提交或核對修復工作。離開頁面會停止後續批次提交，已受理工作仍由後端執行。</p>}
    {unresolved&&<div className="recovery-confirm"><p>受理結果未知；只允許用原 Idempotency-Key 查證。</p>{unresolved.coreProfile&&<p className="small">原 Profile：{unresolved.coreProfile.name} · Revision {unresolved.coreProfile.revisionId}</p>}<button type="button" className="button" disabled={busy||disabled||status.checking||unresolved.revision!==revision||!!sourceJob&&unresolved.jobId!==sourceJob.id} onClick={()=>void execute([unresolved],true)}>使用原識別碼查證／提交</button></div>}
    {message&&<p role="status">{message}</p>}{job&&<Link href={jobLink(job)} onClick={e=>openLink(e,onOpenJob?()=>onOpenJob(job):undefined)}>查看已受理工作</Link>}
    {updates.length>0&&<ul className="processing-stage-list">{updates.map(u=><li key={repairKey(u.intent)} className="processing-stage-row"><span>{name(u.intent.capability)} · {u.message}</span>{u.jobId&&<Link href={jobLink(u.jobId)} onClick={e=>openLink(e,onOpenJob?()=>onOpenJob(u.jobId!):undefined)}>查看工作</Link>}</li>)}</ul>}
  </div>;
}
function JobHistory({api,assetId,revision,first,loading,error,onOpenJob}:{api:RecoveryAPI;assetId:string;revision:number;first:HistoryPage|null;loading:boolean;error:string|null;onOpenJob?:(id:string)=>void}){
  const [cursors,setCursors]=useState<readonly (string|undefined)[]>([undefined]);
  const cursor=cursors.at(-1);
  const read=useRequest(useCallback((signal:AbortSignal)=>cursor?api.history(assetId,revision,cursor,{signal}):Promise.resolve(null),[api,assetId,revision,cursor]));
  const history=cursor?(read.phase==='success'?read.data:null):first;
  const problem=cursor&&read.phase==='error'?read.error.message:!cursor?error:null;
  return <div className="recovery-content">
    {problem?<p role="status">{problem}</p>:!history?<p role="status">{loading||read.phase==='loading'?'讀取中…':'尚未取得工作紀錄'}</p>:<>
      {history.items.length===0?<p>沒有此版本的工作紀錄。</p>:<ul className="processing-stage-list">{history.items.map(j=><li key={j.id} className="processing-stage-row">
        <Icon name={hasJobIssues(j)?'alert':j.state==='succeeded'?'check':'clock'} className="processing-stage-icon"/>
        <div className="processing-stage-main"><Link href={jobLink(j.id)} onClick={e=>openLink(e,onOpenJob?()=>onOpenJob(j.id):undefined)}>{j.plan}</Link><span className="small muted">{j.createdAt?new Date(j.createdAt).toLocaleString('zh-TW'):'時間未取得'} · {j.state==='succeeded'&&hasJobIssues(j)?'部分完成':state(j.state)}</span></div>
        <Link className="text-link small" href={jobLink(j.id)} onClick={e=>openLink(e,onOpenJob?()=>onOpenJob(j.id):undefined)}>查看工作 <Icon name="chevron"/></Link>
      </li>)}</ul>}
      <div className="button-row"><button className="button small-button" disabled={cursors.length===1} onClick={()=>setCursors(v=>v.slice(0,-1))}>上一頁</button><span className="small muted">第 {cursors.length} 頁</span><button className="button small-button" disabled={!history.next} onClick={()=>setCursors(v=>[...v,history.next??undefined])}>下一頁</button>{cursor&&<button type="button" className="button small-button" onClick={read.refresh}>重新讀取本頁</button>}</div>
    </>}
  </div>;
}
/** Mounted only on the dedicated image relationship tab. */
export type RelatedImageLink=Readonly<{key:string;assetId:string;revision:number;label:string;score?:RelationshipScore|null}>;
type RenderRelated=(items:readonly RelatedImageLink[])=>ReactNode;
export function RelatedImages({assetId,revision,renderItems}:{assetId:string;revision:number;renderItems?:RenderRelated}){
  const {api}=useRecovery();
  return <section className="inspector-stack"><h3>關聯圖片</h3>{api?<RelatedList key={assetId+':'+revision} api={api} assetId={assetId} revision={revision} renderItems={renderItems}/>:<p className="muted small">尚未取得圖片關聯服務。</p>}</section>;
}
function RelatedList({api,assetId,revision,renderItems}:{api:RecoveryAPI;assetId:string;revision:number;renderItems?:RenderRelated|undefined}){
  const [cursor,setCursor]=useState<string|undefined>(undefined);
  return <RelatedPage key={cursor??'first'} api={api} assetId={assetId} revision={revision} cursor={cursor} setCursor={setCursor} renderItems={renderItems}/>;
}
function RelatedPage({api,assetId,revision,cursor,setCursor,renderItems}:{api:RecoveryAPI;assetId:string;revision:number;cursor:string|undefined;setCursor:(cursor:string|undefined)=>void;renderItems?:RenderRelated|undefined}){
  const rel=useRequest(useCallback((signal:AbortSignal)=>api.relationships(assetId,cursor,{signal}),[api,assetId,cursor]));
  useRevealPending(rel.phase==='loading');
  const items=useMemo(()=>rel.phase==='success'&&rel.data.revision===revision?rel.data.items.filter(e=>relationshipWithinLimit(e.score)).sort((a,b)=>compareRelationshipScores(a.score,b.score)).map(e=>({key:e.id,assetId:e.assetId,revision:e.revision,label:relations[e.relation]??e.relation,score:e.score})):[],[rel.data,rel.phase,revision]);
  return <div className="recovery-content">{rel.phase==='loading'?<p>讀取中…</p>:rel.phase==='error'?<p className="muted">{rel.error.message}</p>:rel.data.revision!==revision?<p>歷史版本不顯示目前版本的關聯。</p>:<>
    {items.length===0?<p>{rel.data.state==='not_computed'?'尚無關聯分析':'本頁沒有符合條件的關聯圖片'}</p>:renderItems?renderItems(items):<ul className="processing-stage-list">{items.map(e=><li key={e.key}><Link href={'/asset/'+e.assetId+'?revision='+e.revision}>{e.label}</Link></li>)}</ul>}
    {(cursor||rel.data.next)&&<div className="button-row"><button className="button small-button" disabled={!cursor} onClick={()=>setCursor(undefined)}>第一頁</button><button className="button small-button" disabled={!rel.data.next} onClick={()=>setCursor(rel.data.next??undefined)}>下一頁</button></div>}
  </>}</div>;
}
