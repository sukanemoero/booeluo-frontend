import { StepRepairPanel } from '../image-recovery/ui.ts';
import { hasJobIssues,processingHref } from '../image-recovery/index.ts';
import { MaintenancePanel } from './MaintenancePanel.tsx';
import type { JobMaintenanceAPI } from './maintenance.ts';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { SideDrawer } from '../../shared/ui/SideDrawer.tsx';
import { JobProgressBar } from '../../shared/ui/JobProgressBar.tsx';
import { t } from '../../shared/text.ts';
import { useRequest,useRefreshingRequest } from '../../shared/use-request.ts';
import { Link } from '../../shared/navigation.tsx';
import { Badge, EmptyState, Loading, Notice, OfflineState, PageHeader } from '../../shared/ui/common.tsx';
import { CollapsibleSection, CompactToolbar, CopyableValue, PropertyList, ResourceRow, SummaryStrip, TechnicalDetails } from '../../shared/ui/Information.tsx';
import { safeError } from '../../core/errors.ts';
import type { Job, JobsAPI, JobEvents, JobState, JobStep } from './contract.ts';
import { phaseLabel, type ProviderAttempt } from '../../core/processing.ts';
import { initialMonitor, observeJob, type MonitorSnapshot } from './monitor.ts';
import { buildStepForest, canCancel, canRetry, jobLabel, jobStates, jobTone, stepActive, stepGroups, type StepGroup, type StepNode } from './presentation.ts';
import '../../shared/ui/operations-workspace.css';
import { FloatingImageViewer, useImageViewer } from '../image-viewer/ui.ts';
import type { ReadAssetViewer, ViewerCollection, ViewerEntry, ViewerImage, ViewerRatingMode } from '../image-viewer/index.ts';
import { deletionVisibility, type DeletionController } from '../library/index.ts';
import { useDeletionRecords } from '../library/ui.ts';
import { JobPreview, useJobGroupObservations } from './JobImages.tsx';
import { groupJobs, jobDate, jobPreviewEligible, jobWallTime, matchingJobImage } from './workspace-model.ts';
import './jobs-workspace.css';
type ImageProps={assetViewer?:ReadAssetViewer|null;ratingDisplay?:ViewerRatingMode;deletion?:DeletionController|null};
const noJobs:readonly Job[]=[];
const jobHref=(job:Job)=>'/jobs/'+encodeURIComponent(job.id)+(hasJobIssues(job)?'?tab=failures':'');
const assetHref=(job:Pick<Job,'assetId'|'revision'>)=>'/asset/'+encodeURIComponent(job.assetId)+'?revision='+job.revision;

type RenderJob=(job:Job,onBusyChange:(busy:boolean)=>void,onChanged:()=>void)=>ReactNode;
export function JobsPage({ api, limit, assetViewer=null, ratingDisplay='show', deletion=null, renderJob, attention=null }: {api: JobsAPI; limit: number; renderJob?: RenderJob; attention?: ReactNode} & ImageProps) {
  const [drawer,setDrawer]=useState<Job|null>(null),[drawerBusy,setDrawerBusy]=useState(false);
  const [state,setState]=useState<JobState|'all'>('all');
  const [assetInput,setAssetInput]=useState(''),[assetFilter,setAssetFilter]=useState('');
  const [cursors,setCursors]=useState<readonly (string|null)[]>([null]);
  const cursor=cursors.at(-1)??null;
  const result=useRefreshingRequest(useCallback((signal:AbortSignal)=>api.listJobs({limit,...(state==='all'?{}:{state}),...(assetFilter?{assetId:assetFilter}:{}),...(cursor?{cursor}:{})},{signal}),[api,limit,state,cursor,assetFilter]));
  const rows=result.phase==='success'?result.data.items:noJobs;
  const groups=useMemo(()=>groupJobs(rows),[rows]);
  const observed=useJobGroupObservations(groups,api,assetViewer);
  const viewer=useImageViewer();
  const deleted=useDeletionRecords(deletion);
  const visibility=useCallback((entry:ViewerEntry)=>deletionVisibility(deleted,entry.post,entry.assetId),[deleted]);
  const source:ViewerCollection|null=assetViewer?{label:'Jobs / 目前頁面',previous:null,next:null,items:groups.flatMap(group=>{
    const image=observed?.get(group.key)?.image;
    if(!image||deletionVisibility(deleted,image.post,group.assetId)!=='visible')return [];
    return [{key:group.key,assetId:group.assetId,post:image.post,title:image.title,href:assetHref(group),read:async(signal:AbortSignal)=>{
      const fresh=await assetViewer(group.assetId,group.revision,group.key,signal);
      if(!matchingJobImage(group,group.key,fresh))throw new Error('圖片識別不符');
      return fresh;
    }}];
  })}:null;
  const validAsset=!assetInput.trim()||/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(assetInput.trim());
  const hasFilters = state !== 'all' || Boolean(assetFilter);
  return <div className="operations-workspace jobs-workspace">
    <PageHeader eyebrow="PROCESSING / JOBS" title={t.jobs} description="依圖片檢視處理狀態及工作紀錄。"/>
    {attention}
    <CompactToolbar label="任務篩選">
      <label>任務狀態<select value={state} onChange={e=>{setState(jobStates.find(v=>v===e.target.value)??'all');setCursors([null]);}}><option value="all">全部</option>{jobStates.map(s=><option key={s} value={s}>{jobLabel(s)}</option>)}</select></label>
      <details open={Boolean(assetFilter) || !validAsset}>
        <summary className="small muted" style={{ cursor: 'pointer' }}>進階：依 Asset UUID 篩選</summary>
        <form className="jobs-asset-filter" style={{ marginTop: 6 }} onSubmit={e=>{e.preventDefault();if(validAsset){setAssetFilter(assetInput.trim().toLowerCase());setCursors([null]);}}}><label>Asset ID<input value={assetInput} maxLength={36} onChange={e=>setAssetInput(e.target.value)} placeholder="UUID"/></label><button type="submit" className="button" disabled={!validAsset}>篩選</button></form>
      </details>
      <button type="button" className="button" disabled={result.checking} onClick={result.refresh}>{t.refresh}</button>
    </CompactToolbar>
    {!validAsset&&<p className="small" role="status">請輸入有效 Asset UUID，或留空顯示全部。</p>}
    <section className="panel panel-body" aria-busy={result.checking}>
      {result.phase==='success'&&<p className="small muted processing-refresh-status" role="status">{result.checking?'正在更新工作列表；以下為最近取得的資料。':'最近取得的工作列表。'}</p>}
      {result.phase==='loading'?<Loading primary/>:result.phase==='error'?<OfflineState error={result.error} retry={result.refresh}/>:rows.length===0?(
        hasFilters
          ? <EmptyState icon="jobs" title="找不到符合篩選條件的工作" description="目前沒有符合所選狀態或 Asset UUID 的處理工作，請調整條件或清除篩選。" action={<button type="button" className="button" onClick={()=>{setState('all');setAssetInput('');setAssetFilter('');setCursors([null]);}}>清除篩選</button>}/>
          : <EmptyState icon="jobs" title="目前沒有處理工作" description="送出圖片上傳或啟動 AI 分析後，工作進度與執行紀錄會顯示於此。" action={<Link className="button primary" href="/upload">前往上傳中心</Link>}/>
      ):<>
        <SummaryStrip label="本頁任務摘要" compact items={[{id:'images',label:'圖片／版本',value:groups.length},{id:'jobs',label:'任務',value:rows.length},{id:'active',label:'進行中',value:rows.filter(j=>['running','queued','pending','cancel_requested'].includes(j.state)).length},{id:'issues',label:'失敗／重試等待',value:rows.filter(hasJobIssues).length}]}/>
        {groups.map(group=>{
          const observation=observed?.get(group.key),image=observation?.image??null,blocked=deletionVisibility(deleted,image?.post,group.assetId)!=='visible';
          const post=observation?.jobs.values().next().value?.post;
          const title=image?.title??(post?'Post #'+post.postId:'Asset '+group.assetId.slice(0,8));
          return <section className="job-image-group" key={group.key}>
            <ResourceRow visual={<JobPreview image={image} ratingDisplay={ratingDisplay} blocked={blocked} pending={result.checking||!observation||observation.checking} link={image&&!blocked&&source?{href:assetHref(group),key:group.key,onOpen:e=>viewer.open(e,source,group.key)}:null}/>}
              primary={title} secondary={<>Revision {group.revision} · {group.jobs.length} 個本頁任務{observation?.unavailable?' · 部分詳細資料未取得':''}</>}
              actions={<>{!blocked&&<Link className="button small-button" href={processingHref(group.assetId,group.revision)}>處理圖片</Link>}<TechnicalDetails title="Asset 識別"><CopyableValue label="Asset ID" value={group.assetId}/></TechnicalDetails>{image&&!blocked&&<Link className="button small-button" href={assetHref(group)}>圖片詳細資料</Link>}</>}/>
            <div className="jobs-group-rows">{group.jobs.map(summary=>{
              const job=observation?.jobs.get(summary.id)??summary;
              return <ResourceRow key={job.id} primary={<Link href={jobHref(job)} onClick={e=>{if(renderJob&&e.button===0&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey){e.preventDefault();setDrawer(job);setDrawerBusy(false);}}}><strong>{job.plan}</strong></Link>}
                secondary={<><span>建立：{jobDate(job.createdAt)} · 更新：{jobDate(job.updatedAt)}</span><span>安全：{job.securityState??'未取得'} · 儲存：{job.storageState??'未取得'} · AI：{job.aiState??'未取得'}</span>{job.progress&&<span>已終止步驟 {job.progress.completed}/{job.progress.known}{job.progress.expansionFinal?'':'（仍可能展開）'}</span>}</>}
                status={<><Badge tone={job.state==='succeeded'&&hasJobIssues(job)?'warning':jobTone(job.state)}>{job.state==='succeeded'&&hasJobIssues(job)?'部分完成':jobLabel(job.state)}</Badge></>}
                actions={<Link className="button small-button" href={jobHref(job)} onClick={e=>{if(renderJob&&e.button===0&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey){e.preventDefault();setDrawer(job);setDrawerBusy(false);}}}>{hasJobIssues(job)?'處理異常':'工作詳細'}</Link>}/>;
            })}</div>
          </section>;
        })}
      </>}
      <CompactToolbar label="任務分頁"><button type="button" className="button" disabled={cursors.length===1||result.checking} onClick={()=>setCursors(v=>v.slice(0,-1))}>上一頁</button><span>第 {cursors.length} 頁</span><button type="button" className="button" disabled={result.checking||result.phase!=='success'||!result.data.nextCursor} onClick={()=>{if(result.phase==='success'&&result.data.nextCursor){const next=result.data.nextCursor;setCursors(v=>[...v,next]);}}}>下一頁</button></CompactToolbar>
    </section>
    {drawer&&renderJob&&<SideDrawer title="工作詳情" href={jobHref(drawer)} busy={drawerBusy} onClose={()=>{setDrawer(null);result.refresh();}}>{renderJob(drawer,setDrawerBusy,result.refresh)}</SideDrawer>}
    <Notice>只統計目前頁面。詳細資料以最多三組並行讀取，狀態可能晚於列表快照；不代表整庫統計。已終止步驟不是成功率或推論百分比。</Notice>
    {viewer.session&&<FloatingImageViewer session={viewer.session} ratingDisplay={ratingDisplay} onClose={viewer.close} onDetail={viewer.openDetail} visibility={visibility}/>}
  </div>;
}
type DetailTab='flow'|'failures'|'events'|'technical';
const uncertainJobs=new WeakMap<JobsAPI,Map<string,string>>();
function jobUncertainty(api:JobsAPI){let map=uncertainJobs.get(api);if(!map){map=new Map();uncertainJobs.set(api,map);}return map;}
const streamLabels={offline:'連線中斷',connecting:'連線中',connected:'已連線',resync_required:'需要重新同步',closed:'已關閉'} as const;
export function JobDetailPage({api,events,id,initialTab,maintenance=null,adminWrites=async()=>false,assetViewer=null,ratingDisplay='show',deletion=null,embedded=false,expected,onBusyChange,onChanged}:{api:JobsAPI;events:JobEvents;id:string;initialTab?:DetailTab|undefined;maintenance?:JobMaintenanceAPI|null;adminWrites?:()=>Promise<boolean>;embedded?:boolean;expected?:Pick<Job,'assetId'|'revision'|'plan'>;onBusyChange?:(busy:boolean)=>void;onChanged?:()=>void} & ImageProps) {
  const [view,setView]=useState<MonitorSnapshot>(initialMonitor);
  const monitor=useRef<ReturnType<typeof observeJob>|null>(null);
  const pending=useRef<AbortController|null>(null);
  const [busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  const repairRef=useRef<HTMLDivElement>(null);
  const [failuresStarted,setFailuresStarted]=useState(initialTab==='failures');
  const [repairBusy,setRepairBusy]=useState(false);
  const [confirmation,setConfirmation]=useState<{name:'retry'|'cancel';cursor:string}|null>(null);
  const [uncertainCursor,setUncertainCursor]=useState<string|null>(()=>jobUncertainty(api).get(id)??null);
  const markUncertain=(cursor:string)=>{jobUncertainty(api).set(id,cursor);setUncertainCursor(cursor);};
  useEffect(()=>{onBusyChange?.(busy||repairBusy);},[busy,repairBusy,onBusyChange]);
  const viewer=useImageViewer();
  const deleted=useDeletionRecords(deletion);
  const visibility=useCallback((entry:ViewerEntry)=>deletionVisibility(deleted,entry.post,entry.assetId),[deleted]);
  useEffect(()=>{
    setView(initialMonitor);setFailuresStarted(initialTab==='failures');setRepairBusy(false);setConfirmation(null);setNotice('');setBusy(false);setUncertainCursor(jobUncertainty(api).get(id)??null);
    const subscription=observeJob(api,events,id,setView);monitor.current=subscription;
    return ()=>{subscription.dispose();if(monitor.current===subscription)monitor.current=null;pending.current?.abort();pending.current=null;};
  },[api,events,id,initialTab]);
  const refresh=()=>monitor.current?.refresh();
  const mismatch=!!view.job&&!!expected&&(view.job.assetId!==expected.assetId||view.job.revision!==expected.revision||view.job.plan!==expected.plan);
  const job=mismatch?null:view.job,blocked=busy||view.checking||view.error!==null||!!job&&job.cursor===uncertainCursor;
  const eligible=!embedded&&!!job&&jobPreviewEligible(job)&&!view.error;
  const imageId=eligible&&job?job.assetId:null,imageRevision=eligible&&job?job.revision:null;
  const imageRead=useRefreshingRequest(useCallback(async(signal:AbortSignal):Promise<ViewerImage|null>=>{
    if(!assetViewer||!imageId||imageRevision===null)return null;
    const key=imageId+':'+imageRevision;
    const image=await assetViewer(imageId,imageRevision,key,signal);
    return matchingJobImage({assetId:imageId,revision:imageRevision},key,image)?image:null;
  },[assetViewer,imageId,imageRevision]));
  const image=job&&eligible&&imageRead.data&&matchingJobImage(job,job.assetId+':'+job.revision,imageRead.data)?imageRead.data:null;
  const imageBlocked=!!job&&deletionVisibility(deleted,image?.post??job.post,job.assetId)!=='visible';
  const source:ViewerCollection|null=job&&image&&assetViewer&&!imageBlocked?{label:'Job / 圖片',previous:null,next:null,items:[{key:image.key,assetId:job.assetId,post:image.post,title:image.title,href:assetHref(job),read:async signal=>{const fresh=await assetViewer(job.assetId,job.revision,image.key,signal);if(!matchingJobImage(job,image.key,fresh))throw new Error('圖片識別不符');return fresh;}}]}:null;
  const confirmationCurrent=!!confirmation&&!!job&&confirmation.cursor===job.cursor&&!blocked&&!repairBusy&&(confirmation.name==='retry'?canRetry(job):canCancel(job));
  async function action(){
    if(!confirmationCurrent||!confirmation||!job||pending.current)return;
    const ctrl=new AbortController();pending.current=ctrl;jobUncertainty(api).set(id,job.cursor);setBusy(true);setNotice('');setConfirmation(null);
    try{const outcome=await (confirmation.name==='retry'?api.requestRetry(id,{signal:ctrl.signal}):api.requestCancel(id,{signal:ctrl.signal}));if(pending.current===ctrl){if(outcome.kind==='ambiguous')markUncertain(job.cursor);else{jobUncertainty(api).delete(id);setUncertainCursor(null);}setNotice(outcome.kind==='confirmed'?'已收到後端回應，重新查詢任務狀態。':'結果未知，先重新查詢；相同快照禁止重送。');}}
    catch(error){if(pending.current===ctrl){const e=safeError(error);if(['acceptance_unknown','unavailable','timeout','offline','canceled','unknown'].includes(e.code))markUncertain(job.cursor);else{jobUncertainty(api).delete(id);setUncertainCursor(null);}setNotice(e.message);}}
    finally{if(pending.current===ctrl){pending.current=null;setBusy(false);refresh();onChanged?.();}}
  }
  return <div className="operations-workspace job-detail-workspace">
    {!embedded&&<><Link className="text-link back-link" href="/jobs">返回工作</Link>
    <PageHeader eyebrow="PROCESSING / JOB DETAIL" title={job?(image?.title??(job.post?'Post #'+job.post.postId:'Asset '+job.assetId.slice(0,8))):`Job ${id.slice(0,8)}`} description={job?`Job ${id.slice(0,8)} · Revision ${job.revision}`:t.jobHelp} action={<button className="button" disabled={busy} onClick={refresh}>{t.refresh}</button>}/></>}
    {mismatch&&<Notice>工作識別與來源不符，已停止顯示及操作。</Notice>}
    {notice&&<Notice>{notice}</Notice>}
    {job&&view.error&&<Notice>暫時無法更新；以下為最後取得的快照。{view.error.message}</Notice>}
    {!job?<section className="panel">{mismatch?<p>無法確認工作識別。</p>:view.error?<OfflineState error={view.error} retry={refresh}/>:<Loading primary={!embedded}/>}</section>:<>
      <section className="panel panel-body operations-summary">
        {embedded?<div className="processing-section-heading"><div><h3>{job.plan}</h3><span className="small muted">Revision {job.revision} · {jobDate(job.createdAt)}</span></div><button className="button small-button" disabled={busy||repairBusy} onClick={refresh}>{t.refresh}</button></div>:<ResourceRow visual={<JobPreview image={image} ratingDisplay={ratingDisplay} blocked={imageBlocked} pending={imageRead.checking&&eligible} link={image&&source?{href:assetHref(job),key:image.key,onOpen:e=>viewer.open(e,source,image.key)}:null}/>}
          primary={job.plan} secondary={<>建立：{jobDate(job.createdAt)} · 更新：{jobDate(job.updatedAt)}{job.finishedAt?' · 終止：'+jobDate(job.finishedAt):''}{jobWallTime(job)?' · 牆鐘耗時 '+jobWallTime(job):''}</>}
          actions={image&&source?<Link href={assetHref(job)} className="button small-button">圖片詳細資料</Link>:undefined}/>}
        {uncertainCursor===job.cursor&&<Notice>結果仍未確認；等待新的後端快照，不再送出相同操作。</Notice>}
        <div className="operations-toolbar"><Badge tone={job.state==='succeeded'&&hasJobIssues(job)?'warning':jobTone(job.state)}>{job.state==='succeeded'&&hasJobIssues(job)?'部分完成':jobLabel(job.state)}</Badge><span className="muted small">事件串流：{streamLabels[view.stream]}{view.checking?' · 更新快照中':''}</span></div>
        <p className="small muted">安全：{job.securityState??'未取得'} · 儲存：{job.storageState??'未取得'} · AI：{job.aiState??'未取得'}</p>
        <JobProgressBar progress={job.progress} stale={view.checking||!!view.error}/>
        {(job.partial||job.outcome==='partial'||job.missingEvidence.length>0)&&<Notice>證據缺失／部分結果：{job.missingEvidence.join(', ')||'後端回報部分成功'}；不代表原圖儲存失敗。</Notice>}
        {['uncertain','unresolved'].includes(job.storageState??'')&&<Notice>儲存狀態待確認，不允許直接重試。</Notice>}
        {job.state==='cancel_requested'&&<p className="small">取消已提出；等待後端確認，不重複送出。</p>}
        <div className="button-row">
          {!embedded&&job.post&&!imageBlocked&&!view.error&&<Link className="button" href={'/posts/'+encodeURIComponent(job.post.instanceId)+'/'+encodeURIComponent(job.post.postId)}>檢視已儲存圖片</Link>}
          {job.state==='succeeded'&&hasJobIssues(job)?<button type="button" className="button primary" disabled={blocked||repairBusy||imageBlocked||job.storageState!=='stored'} onClick={()=>repairRef.current?.scrollIntoView({block:'nearest'})}>重試失敗階段</button>:<button type="button" className="button" disabled={blocked||repairBusy||!canRetry(job)} onClick={()=>setConfirmation({name:'retry',cursor:job.cursor})}>重試整個工作</button>}
          <button type="button" className="button" disabled={blocked||repairBusy||!canCancel(job)} onClick={()=>setConfirmation({name:'cancel',cursor:job.cursor})}>{t.cancel}</button>
        </div>
        {confirmation&&<section className="operations-confirm" aria-label="確認任務操作"><h3>{confirmation.name==='retry'?'確認重試':'確認取消'}</h3><p>{confirmation.name==='retry'?'由後端判斷可重試範圍；可能重新執行並產生費用。':'取消是工作請求，不會刪除已儲存圖片，也不能召回已送出的上游請求。'}</p>{!confirmationCurrent&&<p>目前無法確認原快照；請關閉並核對最新狀態。</p>}<div className="button-row"><button className="button primary" type="button" disabled={!confirmationCurrent} onClick={()=>void action()}>確認送出一次</button><button className="button" type="button" onClick={()=>setConfirmation(null)}>關閉</button></div></section>}
      </section>
      {!imageBlocked&&job.storageState==='stored'&&hasJobIssues(job)&&<div ref={repairRef}><StepRepairPanel assetId={job.assetId} revision={job.revision} sourceJob={job} disabled={blocked||!!confirmation} onBusyChange={setRepairBusy} onChanged={()=>{refresh();onChanged?.();}}/></div>}
      {!embedded&&!imageBlocked&&<Link className="text-link" href={processingHref(job.assetId,job.revision)}>圖片的 Processing 工作區</Link>}
      <section className="panel panel-body"><JobFlow job={job}/></section>
      <details className="job-diagnostic" open={failuresStarted} onToggle={e=>setFailuresStarted(e.currentTarget.open)}><summary>異常與重試紀錄</summary><section className="panel-body"><p className="small">當前失敗、等待原因及已記錄歷史分開呈現。容量延後不等於失敗重試。</p>{(job.steps??[]).filter(s=>s.state==='failed'||s.state==='retry_wait'||s.blockedReason||s.errorCode).map((s,i)=><div className="operations-issue" key={s.id??i}><strong>{s.name} · {jobLabel(s.state)}</strong><p>{s.blockedReason??s.errorCode??'原因未提供'}{s.errorClass?` · ${s.errorClass}`:''}</p></div>)}
        {job.failureHistoryAvailable?(failuresStarted&&<FailureHistory api={api} id={id}/>):<p>後端未提供失敗歷史查詢能力；不代表沒有歷史失敗。</p>}
      </section></details>
      <details className="job-diagnostic"><summary>事件通知</summary><section className="panel-body"><p>串流：{streamLabels[view.stream]} · 最新確認快照 seq {job.cursor}</p><p className="muted small">最近最多 40 筆本頁接收的通知；時間為瀏覽器接收時間，並非後端執行時間。SSE 只通知重新讀取快照，不是完整執行日誌。</p>{view.recentEvents.length?<ol className="operations-list">{[...view.recentEvents].reverse().map((event,i)=><li key={`${event.seq}:${event.kind}:${event.receivedAt}:${i}`}><strong>#{event.seq} · {event.kind==='changed'?'快照更新通知':event.kind==='resync_required'?'需要重新同步':'串流結束通知'}</strong><p className="muted small">{event.receivedAt}</p></li>)}</ol>:<p>本頁尚未接收到事件通知。</p>}</section></details>
      <details className="job-diagnostic"><summary>技術詳細資料</summary><section className="panel-body"><PropertyList items={[
        ['Job ID',<CopyableValue label="Job ID" value={job.id}/>],['Asset ID',<CopyableValue label="Asset ID" value={job.assetId}/>],['建立時間',jobDate(job.createdAt)],['更新時間',jobDate(job.updatedAt)],['終止時間',jobDate(job.finishedAt)],['取消提出時間',jobDate(job.cancelRequestedAt)],['Execution plan',job.plan],['Configuration Revision',job.configurationRevision??'後端未回報'],['Asset Revision',job.revision],['State',job.state],['Outcome',job.outcome??'未提供'],['安全掃描',job.securityState??'未取得'],['永久儲存',job.storageState??'未取得'],['AI',job.aiState??'未取得'],['Event seq',job.cursor],['自動寫回受理政策',`${job.writebackOptOut===true?'本次不寫回':job.writebackOptOut===false?'沿用全域政策':'未提供'}${job.writebackReason?` · ${job.writebackReason}`:''}（非寫回結果）`],['診斷資料',job.diagnosticsStatus??'未提供'],
      ]}/>{job.aiCapabilities&&<TechnicalDetails title="AI 處理能力"><PropertyList items={Object.entries(job.aiCapabilities)}/></TechnicalDetails>}{job.branches&&<TechnicalDetails title="動態分支紀錄" summary={`${job.branches.length} 筆`}><PropertyList items={job.branches.map(b=>[b.step,`${b.outcome} · ${b.childCount} children${b.childrenOptional?' · optional':''}`] as const)}/></TechnicalDetails>}</section></details>
      {maintenance&&(!embedded?<details className="job-diagnostic"><summary>進階維護</summary><MaintenancePanel api={maintenance} job={job} adminWrites={adminWrites} blocked={blocked||repairBusy} onChanged={refresh}/></details>:<Link className="text-link small" href={jobHref(job)}>完整工作頁／進階維護</Link>)}
    </>}
    {viewer.session&&<FloatingImageViewer session={viewer.session} ratingDisplay={ratingDisplay} onClose={viewer.close} onDetail={viewer.openDetail} visibility={visibility}/>}
  </div>;
}
const groupLabels:Record<StepGroup,string>={attention:'需注意',active:'執行中',waiting:'等待執行',finished:'已終止'};
function JobFlow({job}:{job:Job}){
  if(job.steps===null)return <p>後端未提供步驟明細。</p>;
  if(!job.steps.length)return <p>尚無已取得的步驟。</p>;
  const activeIds=job.progress?.activeStepIds,roots=buildStepForest(job.steps,activeIds);
  return <><h2>處理步驟</h2><p className="muted small">按狀態整理；子項只表示後端回報的 Fan-out 父子關聯，不表示執行順序、DAG 依賴或平行度。各組包含子項，計數不是成功率。</p>{stepGroups.map(group=>{const nodes=roots.filter(r=>r.group===group);return nodes.length>0&&<CollapsibleSection key={group} title={groupLabels[group]} summary={`${nodes.reduce((n,r)=>n+r.count,0)} 個步驟（含子項）`} defaultOpen={group!=='finished'}><ul className="operations-step-tree">{nodes.map(node=><StepTree key={node.key} node={node} activeIds={activeIds}/>)}</ul></CollapsibleSection>;})}<p className="muted small">執行階段是當次 Attempt 最後觀測到的檢查點；HTTP 傳送／等待不代表已開始模型推論。</p></>;
}
function StepTree({node,activeIds}:{node:StepNode;activeIds:readonly string[]|null|undefined}){
  const s=node.step,active=stepActive(s,activeIds),e=s.execution;
  return <li><CollapsibleSection title={<><strong>{s.name}</strong><Badge tone={jobTone(s.state)}>{jobLabel(s.state)}</Badge>{s.optional&&<small>選用</small>}</>} summary={`Attempt ${s.attempts}${s.blockedReason?` · ${s.blockedReason}`:''}${s.errorCode?` · ${s.errorCode}`:''}${e?.phase?` · ${phaseLabel(e.phase)}`:''}${node.children.length?` · ${node.count-1} 個子項`:''}${node.linkIssue?` · ${node.linkIssue}`:''}`} defaultOpen={node.group==='attention'||node.group==='active'}>
    <StepDetails step={s} active={active}/>{node.children.length>0&&<ul className="operations-step-tree">{node.children.map(child=><StepTree key={child.key} node={child} activeIds={activeIds}/>)}</ul>}
  </CollapsibleSection></li>;
}
function StepDetails({step,active}:{step:JobStep;active:boolean}){
  const e=step.execution;
  return <div className="operations-step-details">
    {step.parentStepId&&<small>Fan-out: {step.branchKey??step.parentStepId}</small>}
    {step.blockedReason&&<p className="small">等待原因：{step.blockedReason==='waiting_for_provider_capacity'?'等待 Provider 容量／預算（尚未計入失敗重試）':step.blockedReason}{step.blockedSince?` · ${step.blockedSince}`:''}</p>}
    {step.capacityDeferrals!==null&&<p className="small">容量延後 {step.capacityDeferrals} 次 · 已用重試額度 {step.retryBudgetUsed??'—'}</p>}
    {step.errorClass&&<p className="small">Failure class: {step.errorClass}</p>}
    <p className="small">{e?`${active?'目前觀測階段':'最後觀測階段'}：${e.phase?phaseLabel(e.phase):'未知'}${e.progress?` · ${e.progress.completed}/${e.progress.total} items`:''}`:'未取得此 Attempt 的執行診斷。'}</p>
    {e?.provider&&(e.provider.errorCode||e.provider.costStatus)&&<p className="small">Provider：{e.provider.errorCode??'未提供錯誤代碼'} · 成本 {e.provider.costStatus??'未提供'}</p>}
    <TechnicalDetails title="執行診斷"><PropertyList items={[
      ['Step ID',step.id?<CopyableValue label="Step ID" value={step.id}/>:'未提供'],['開始時間',jobDate(step.startedAt)],['終止時間',jobDate(step.finishedAt)],['下次執行時間',jobDate(step.dueAt)],['Parent Step ID',step.parentStepId??'未提供'],['Dispatch generation',step.dispatchGeneration??'未提供'],['Bound Execution Profile',step.profileId??'未提供'],['State',step.state],
      ...(e?[
        ['Worker role',e.workerRole??'未提供'],['First checkpoint',e.firstCheckpointAt??'未提供'],['Phase observed at',e.phaseObservedAt??'未提供'],['Phase event seq',e.phaseEventSeq??'未提供'],['Recorded provider requests',e.providerRequestCount],
      ] as const:[]),
    ]}/>{e?.provider&&<ProviderDetails provider={e.provider}/>}</TechnicalDetails>
  </div>;
}
function ProviderDetails({ provider: p }: { provider: ProviderAttempt }) {
  const flag = (v: boolean | null) => v === null ? '未提供' : String(v);
  return <section aria-label="Provider 診斷">
    <h4>最近記錄的 Provider Request（非送達證明）</h4>
    <dl>
      <dt>Request ID</dt><dd>{p.id}</dd>
      <dt>Capability / class</dt><dd>{p.capability ?? '未提供'} / {p.requestClass ?? '未提供'}</dd>
      <dt>Connection / Model</dt><dd>{p.connection ?? '未提供'} / {p.model ?? '未提供'}</dd>
      <dt>State / HTTP</dt><dd>{p.state ?? '未提供'} / {p.httpStatus ?? '未提供'}</dd>
      <dt>Duration</dt><dd>{p.durationMs === null ? '未提供' : `${p.durationMs} ms`}</dd>
      <dt>Failure</dt><dd>{p.errorCode ?? '未提供'} / {p.failureClass ?? '未提供'}</dd>
      <dt>Cost / settlement</dt><dd>{p.costStatus ?? '未提供'} / {p.settlement ?? '未提供'}</dd>
      <dt>Created / finished</dt><dd>{p.createdAt ?? '未提供'} / {p.finishedAt ?? '未提供'}</dd>
      <dt>Requested routing only</dt><dd>{p.routing.only.join(', ') || '未提供'}</dd>
      <dt>Require parameters</dt><dd>{flag(p.routing.requireParameters)}</dd>
      <dt>Data collection</dt><dd>{p.routing.dataCollection ?? '未提供'}</dd>
      <dt>ZDR / Allow fallbacks</dt><dd>{flag(p.routing.zdr)} / {flag(p.routing.allowFallbacks)}</dd>
    </dl>
    <p className="muted small">這是請求路由條件，不是實際選中的上游，也不能據此推論某條件造成 404。</p>
  </section>;
}
function FailureHistory({ api, id }: { api: JobsAPI; id: string }) {
  const [after, setAfter] = useState<number | null>(null);
  const result = useRequest(useCallback((signal: AbortSignal) => api.listFailures(id, { limit: 50, ...(after !== null ? { after } : {}) }, { signal }), [api, id, after]));
  return <>
    <button className="button" onClick={result.refresh}>{t.refresh}</button>
    {result.phase === 'loading' ? <Loading /> : result.phase === 'error' ? <OfflineState error={result.error} retry={result.refresh} /> : <>
      {result.data.items.length === 0 ? <p>本頁沒有失敗紀錄。</p> : <ol className="data-list">{result.data.items.map((failure) => <li key={failure.id}>
        <div className="operations-failure-row"><strong>{failure.code}</strong><p className="small">{failure.failureClass} · {failure.category} · Attempt {failure.attempt}</p><p className="small">下一步：{failure.nextAction} · 可重試：{failure.retryable?'是':'否'}{failure.nextRetryAt?` · ${failure.nextRetryAt}`:''}</p><p className="muted small">{failure.occurredAt??'時間未提供'}</p><TechnicalDetails title="失敗詳細資料"><PropertyList items={[
          ['Step ID',failure.stepId],['Failure ID',failure.id],['Source',failure.source??'未提供'],['Trace',failure.traceId??'未提供'],
        ]}/></TechnicalDetails></div>
      </li>)}</ol>}
      <div className="button-row"><button className="button" disabled={after === null} onClick={() => setAfter(null)}>第一頁</button><button className="button" disabled={result.data.nextAfter === null} onClick={() => setAfter(result.data.nextAfter)}>下一頁</button></div>
    </>}
  </>;
}
