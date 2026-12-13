import { MaintenancePanel } from './MaintenancePanel.tsx';
import type { JobMaintenanceAPI } from './maintenance.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../../shared/text.ts';
import { useRequest } from '../../shared/use-request.ts';
import { Link } from '../../shared/navigation.tsx';
import { Badge, EmptyState, Loading, Notice, OfflineState, PageHeader } from '../../shared/ui/common.tsx';
import { CollapsibleSection, PropertyList, SummaryStrip, TechnicalDetails } from '../../shared/ui/Information.tsx';
import { safeError } from '../../core/errors.ts';
import type { Job, JobsAPI, JobEvents, JobState, JobStep } from './contract.ts';
import { phaseLabel, type ProviderAttempt } from '../../core/processing.ts';
import { initialMonitor, observeJob, type MonitorSnapshot } from './monitor.ts';
import { buildStepForest, canCancel, canRetry, jobLabel, jobStates, jobTone, stepActive, stepGroups, type StepGroup, type StepNode } from './presentation.ts';
import '../../shared/ui/operations-workspace.css';

export function JobsPage({ api, limit }: {api: JobsAPI; limit: number}) {
  const [state,setState]=useState<JobState|'all'>('all');
  const [cursors,setCursors]=useState<readonly (string|null)[]>([null]);
  const cursor=cursors.at(-1)??null;
  const result=useRequest(useCallback((signal:AbortSignal)=>api.listJobs({limit,...(state==='all'?{}:{state}),...(cursor?{cursor}:{})},{signal}),[api,limit,state,cursor]));
  return <div className="operations-workspace">
    <PageHeader eyebrow="PROCESSING / JOBS" title={t.jobs} description={t.jobHelp} />
    <div className="operations-toolbar"><label>任務狀態<select value={state} onChange={e=>{setState(jobStates.find(v=>v===e.target.value)??'all');setCursors([null]);}}><option value="all">全部</option>{jobStates.map(s=><option key={s} value={s}>{jobLabel(s)}</option>)}</select></label><button type="button" className="button" onClick={result.refresh}>{t.refresh}</button></div>
    <section className="panel panel-body">
      {result.phase==='loading'?<Loading/>:result.phase==='error'?<OfflineState error={result.error} retry={result.refresh}/>:result.data.items.length===0?<EmptyState icon="jobs"/>:<ul className="operations-list">{result.data.items.map(job=><li key={job.id} className="job-list-row">
        <div><Link href={`/jobs/${encodeURIComponent(job.id)}`} title={job.id}><strong>{job.plan}</strong> · {job.id.slice(0,8)}</Link><p className="muted small">{job.post?`Post #${job.post.postId} · `:''}Revision {job.revision}{job.progress?` · 已終止 ${job.progress.completed}/${job.progress.known}${job.progress.expansionFinal?'':'（仍可能展開）'}`:''}</p></div>
        <div className="button-row"><Badge tone={jobTone(job.state)}>{jobLabel(job.state)}</Badge>{(job.partial||job.outcome==='partial')&&<Badge tone="warning">部分結果</Badge>}</div>
      </li>)}</ul>}
      <div className="operations-toolbar"><button type="button" className="button" disabled={cursors.length===1||result.phase==='loading'} onClick={()=>setCursors(v=>v.slice(0,-1))}>上一頁</button><span>第 {cursors.length} 頁</span><button type="button" className="button" disabled={result.phase!=='success'||!result.data.nextCursor} onClick={()=>{if(result.phase==='success'&&result.data.nextCursor){const next=result.data.nextCursor;setCursors(v=>[...v,next]);}}}>下一頁</button></div>
    </section>
    <Notice>{t.jobHelp}</Notice>
  </div>;
}
const detailTabs=[{id:'flow',label:'處理流程'},{id:'failures',label:'異常與重試'},{id:'events',label:'事件通知'},{id:'technical',label:'詳細資料'}] as const;
type DetailTab=typeof detailTabs[number]['id'];
const streamLabels={offline:'連線中斷',connecting:'連線中',connected:'已連線',resync_required:'需要重新同步',closed:'已關閉'} as const;
export function JobDetailPage({api,events,id,maintenance=null,adminWrites=async()=>false}:{api:JobsAPI;events:JobEvents;id:string;maintenance?:JobMaintenanceAPI|null;adminWrites?:()=>Promise<boolean>}) {
  const [view,setView]=useState<MonitorSnapshot>(initialMonitor);
  const monitor=useRef<ReturnType<typeof observeJob>|null>(null);
  const pending=useRef<AbortController|null>(null);
  const [busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  const [tab,setTab]=useState<DetailTab>('flow');
  const [failuresStarted,setFailuresStarted]=useState(false);
  const [confirmation,setConfirmation]=useState<{name:'retry'|'cancel';cursor:string}|null>(null);
  useEffect(()=>{
    setView(initialMonitor);setTab('flow');setFailuresStarted(false);setConfirmation(null);setNotice('');setBusy(false);
    const subscription=observeJob(api,events,id,setView);monitor.current=subscription;
    return ()=>{subscription.dispose();if(monitor.current===subscription)monitor.current=null;pending.current?.abort();pending.current=null;};
  },[api,events,id]);
  const refresh=()=>monitor.current?.refresh();
  const job=view.job,blocked=busy||view.checking||view.error!==null;
  const confirmationCurrent=!!confirmation&&!!job&&confirmation.cursor===job.cursor&&!blocked&&(confirmation.name==='retry'?canRetry(job):canCancel(job));
  async function action(){
    if(!confirmationCurrent||!confirmation||!job||pending.current)return;
    const ctrl=new AbortController();pending.current=ctrl;setBusy(true);setNotice('');setConfirmation(null);
    try{const outcome=await (confirmation.name==='retry'?api.requestRetry(id,{signal:ctrl.signal}):api.requestCancel(id,{signal:ctrl.signal}));if(pending.current===ctrl)setNotice(outcome.kind==='confirmed'?'已收到後端回應，重新查詢任務狀態。':'結果未知，先重新查詢，不會自動重送。');}
    catch(error){if(pending.current===ctrl)setNotice(safeError(error).message);}
    finally{if(pending.current===ctrl){pending.current=null;setBusy(false);refresh();}}
  }
  return <div className="operations-workspace">
    <Link className="text-link back-link" href="/jobs">{t.jobs}</Link>
    <PageHeader eyebrow="PROCESSING / JOB DETAIL" title={job?job.plan:`Job ${id.slice(0,8)}`} description={job?`Job ${id.slice(0,8)} · Revision ${job.revision}`:t.jobHelp} action={<button className="button" disabled={busy} onClick={refresh}>{t.refresh}</button>}/>
    {notice&&<Notice>{notice}</Notice>}
    {job&&view.error&&<Notice>暫時無法更新；以下為最後取得的快照。{view.error.message}</Notice>}
    {!job?<section className="panel">{view.error?<OfflineState error={view.error} retry={refresh}/>:<Loading/>}</section>:<>
      <section className="panel panel-body operations-summary">
        <div className="operations-toolbar"><Badge tone={jobTone(job.state)}>{jobLabel(job.state)}</Badge>{job.outcome==='partial'&&<Badge tone="warning">部分結果</Badge>}<span className="muted small">事件串流：{streamLabels[view.stream]}{view.checking?' · 更新快照中':''}</span></div>
        <SummaryStrip label="任務摘要" items={[
          {id:'security',label:'安全掃描',value:job.securityState??'未取得'},
          {id:'storage',label:'永久儲存',value:job.storageState??'未取得'},
          {id:'ai',label:'AI',value:job.aiState??'未取得'},
          {id:'progress',label:'已終止步驟',value:job.progress?`${job.progress.completed} / ${job.progress.known}`:'未取得',detail:job.progress?(job.progress.expansionFinal?'分支展開已結束':'仍可能展開分支'):undefined},
        ]}/>
        {job.progress&&<p className="muted small">終止包含失敗與取消，不是成功率、模型推論百分比或剩餘時間。</p>}
        {job.progress?.stateCounts&&<p className="small">{Object.entries(job.progress.stateCounts).filter(([,n])=>n>0).map(([s,n])=>`${jobStates.find(x=>x===s)?jobLabel(s as JobState):s}: ${n}`).join(' · ')||'沒有回報非零狀態'}</p>}
        {job.progress?.activeStepIds&&<p className="small">執行中或取消確認中的步驟：{job.progress.activeStepIds.length}</p>}
        {(job.partial||job.outcome==='partial'||job.missingEvidence.length>0)&&<Notice>證據缺失／部分結果：{job.missingEvidence.join(', ')||'後端回報部分成功'}；不代表原圖儲存失敗。</Notice>}
        {['uncertain','unresolved'].includes(job.storageState??'')&&<Notice>儲存狀態待確認，不允許直接重試。</Notice>}
        {job.state==='cancel_requested'&&<p className="small">取消已提出；等待後端確認，不重複送出。</p>}
        <div className="button-row">
          {job.post&&<Link className="button" href={'/posts/'+encodeURIComponent(job.post.instanceId)+'/'+encodeURIComponent(job.post.postId)}>檢視已儲存圖片</Link>}
          <button type="button" className="button" disabled={blocked||!canRetry(job)} onClick={()=>setConfirmation({name:'retry',cursor:job.cursor})}>{t.retry}</button>
          <button type="button" className="button" disabled={blocked||!canCancel(job)} onClick={()=>setConfirmation({name:'cancel',cursor:job.cursor})}>{t.cancel}</button>
        </div>
        {confirmation&&<section className="operations-confirm" aria-label="確認任務操作"><h3>{confirmation.name==='retry'?'確認重試':'確認取消'}</h3><p>{confirmation.name==='retry'?'由後端判斷可重試範圍；可能重新執行並產生費用。':'取消是工作請求，不會刪除已儲存圖片，也不能召回已送出的上游請求。'}</p>{!confirmationCurrent&&<p>目前無法確認原快照；請關閉並核對最新狀態。</p>}<div className="button-row"><button className="button primary" type="button" disabled={!confirmationCurrent} onClick={()=>void action()}>確認送出一次</button><button className="button" type="button" onClick={()=>setConfirmation(null)}>關閉</button></div></section>}
      </section>
      {maintenance&&<MaintenancePanel api={maintenance} job={job} adminWrites={adminWrites} blocked={blocked} onChanged={refresh}/>}
      <nav className="operations-tabs" aria-label="任務資訊分頁">{detailTabs.map(item=><button type="button" key={item.id} aria-pressed={tab===item.id} onClick={()=>{setTab(item.id);if(item.id==='failures')setFailuresStarted(true);}}>{item.label}</button>)}</nav>
      <section className="panel panel-body" hidden={tab!=='flow'}><JobFlow job={job}/></section>
      <section className="panel panel-body" hidden={tab!=='failures'}><h2>異常與重試</h2><p className="small">當前失敗、等待原因及已記錄歷史分開呈現。容量延後不等於失敗重試。</p>{(job.steps??[]).filter(s=>s.state==='failed'||s.state==='retry_wait'||s.blockedReason||s.errorCode).map((s,i)=><div className="operations-issue" key={s.id??i}><strong>{s.name} · {jobLabel(s.state)}</strong><p>{s.blockedReason??s.errorCode??'原因未提供'}{s.errorClass?` · ${s.errorClass}`:''}</p></div>)}
        {job.failureHistoryAvailable?(failuresStarted&&<FailureHistory api={api} id={id}/>):<p>後端未提供失敗歷史查詢能力；不代表沒有歷史失敗。</p>}
      </section>
      <section className="panel panel-body" hidden={tab!=='events'}><h2>事件通知</h2><p>串流：{streamLabels[view.stream]} · 最新確認快照 seq {job.cursor}</p><p className="muted small">最近最多 40 筆本頁接收的通知；時間為瀏覽器接收時間，並非後端執行時間。SSE 只通知重新讀取快照，不是完整執行日誌。</p>{view.recentEvents.length?<ol className="operations-list">{[...view.recentEvents].reverse().map((event,i)=><li key={`${event.seq}:${event.kind}:${event.receivedAt}:${i}`}><strong>#{event.seq} · {event.kind==='changed'?'快照更新通知':event.kind==='resync_required'?'需要重新同步':'串流結束通知'}</strong><p className="muted small">{event.receivedAt}</p></li>)}</ol>:<p>本頁尚未接收到事件通知。</p>}</section>
      <section className="panel panel-body" hidden={tab!=='technical'}><h2>任務詳細資料</h2><PropertyList items={[
        ['Job ID',job.id],['Asset ID',job.assetId],['Execution plan',job.plan],['Configuration Revision',job.configurationRevision??'後端未回報'],['Asset Revision',job.revision],['State',job.state],['Outcome',job.outcome??'未提供'],['安全掃描',job.securityState??'未取得'],['永久儲存',job.storageState??'未取得'],['AI',job.aiState??'未取得'],['Event seq',job.cursor],['自動寫回受理政策',`${job.writebackOptOut===true?'本次不寫回':job.writebackOptOut===false?'沿用全域政策':'未提供'}${job.writebackReason?` · ${job.writebackReason}`:''}（非寫回結果）`],['診斷資料',job.diagnosticsStatus??'未提供'],
      ]}/>{job.aiCapabilities&&<TechnicalDetails title="AI 處理能力"><PropertyList items={Object.entries(job.aiCapabilities)}/></TechnicalDetails>}{job.branches&&<TechnicalDetails title="動態分支紀錄" summary={`${job.branches.length} 筆`}><PropertyList items={job.branches.map(b=>[b.step,`${b.outcome} · ${b.childCount} children${b.childrenOptional?' · optional':''}`] as const)}/></TechnicalDetails>}</section>
    </>}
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
      ['Step ID',step.id??'未提供'],['Parent Step ID',step.parentStepId??'未提供'],['Dispatch generation',step.dispatchGeneration??'未提供'],['Bound Execution Profile',step.profileId??'未提供'],['State',step.state],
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
