import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../../shared/text.ts';
import { useRequest } from '../../shared/use-request.ts';
import { Link } from '../../shared/navigation.tsx';
import { Badge, EmptyState, Loading, Notice, OfflineState, PageHeader } from '../../shared/ui/common.tsx';
import { safeError } from '../../core/errors.ts';
import type { JobsAPI, JobEvents, JobState, JobStep } from './contract.ts';
import { phaseLabel, type ProviderAttempt } from '../../core/processing.ts';
import { initialMonitor, observeJob, type MonitorSnapshot } from './monitor.ts';
export function JobsPage({ api, limit }: {
  api: JobsAPI;
  limit: number;
}) {
  const [state, setState] = useState<JobState | 'all'>('all');
  const result = useRequest(useCallback((signal: AbortSignal) => api.listJobs({ limit, ...(state !== 'all' ? { state } : {}) }, { signal }), [api, limit, state]));
  const states = ['pending', 'queued', 'running', 'retry_wait', 'failed', 'succeeded'] as const;
  return <>
    <PageHeader eyebrow="PROCESSING / JOBS" title={t.jobs} description={t.jobHelp} />
    <div className="tabs">
      <button aria-pressed={state === 'all'} onClick={() => setState('all')}>{t.all}</button>
      {states.map((value) => <button key={value} aria-pressed={state === value} onClick={() => setState(value)}>{value}</button>)}
    </div>
    <section className="panel">
      <div className="table-heading">
        <span>Job ID</span>
        <span>{t.state}</span>
        <span>{t.details}</span>
      </div>
      {result.phase === 'loading' ? <Loading /> : result.phase === 'error' ? <OfflineState error={result.error} retry={result.refresh} /> : result.data.items.length === 0 ? <EmptyState icon="jobs" /> : <ul className="data-list">{result.data.items.map((job) => <li key={job.id}>
        <Link href={`/jobs/${encodeURIComponent(job.id)}`}>{job.id}</Link>
        <Badge>{job.outcome === 'partial' ? 'partial' : job.state}</Badge>
        <span>
          {job.plan}
        </span>
      </li>)}</ul>}
    </section>
    <Notice>{t.jobHelp}</Notice>
  </>;
}
export function JobDetailPage({ api, events, id }: { api: JobsAPI; events: JobEvents; id: string }) {
  const [view, setView] = useState<MonitorSnapshot>(initialMonitor);
  const monitor = useRef<ReturnType<typeof observeJob> | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [showFailures, setShowFailures] = useState(false);
  useEffect(() => {
    setView(initialMonitor); setShowFailures(false);
    const subscription = observeJob(api, events, id, setView);
    monitor.current = subscription;
    return () => { subscription.dispose(); if (monitor.current === subscription) monitor.current = null; };
  }, [api, events, id]);
  const refresh = () => monitor.current?.refresh();
  async function action(name: 'retry' | 'cancel') {
    if (busy || view.error || view.checking || !view.job) return;
    setBusy(true); setNotice('');
    try {
      const outcome = await (name === 'retry' ? api.requestRetry(id) : api.requestCancel(id));
      setNotice(outcome.kind === 'confirmed' ? '已收到後端回應，重新查詢任務狀態。' : '結果未知，先重新查詢，不會自動重送。');
    } catch (error) { setNotice(safeError(error).message); }
    finally { setBusy(false); refresh(); }
  }
  const job = view.job;
  const blocked = busy || view.checking || view.error !== null;
  return <>
    <Link className="text-link back-link" href="/jobs">{t.jobs}</Link>
    <PageHeader eyebrow="PROCESSING / JOB DETAIL" title={id} description={t.jobHelp} action={<button className="button" onClick={refresh}>{t.refresh}</button>} />
    <p className="muted small">事件串流：{view.stream}{view.checking ? ' · 更新快照中' : ''}</p>
    {notice && <Notice>{notice}</Notice>}
    {job && view.error && <Notice>暫時無法更新；以下為最後取得的快照。{view.error.message}</Notice>}
    <div className="panel">{!job ? view.error ? <OfflineState error={view.error} retry={refresh} /> : <Loading /> : <div className="panel-body">
      <Badge>{job.state}</Badge>
      <dl>
        <dt>Execution plan</dt><dd>{job.plan}</dd>
        <dt>Outcome</dt><dd>{job.outcome ?? '未提供'}</dd>
        <dt>安全掃描</dt><dd>{job.securityState ?? '未取得'}</dd>
        <dt>永久儲存</dt><dd>{job.storageState ?? '未取得'}</dd>
        <dt>AI</dt><dd>{job.aiState ?? '未取得'}</dd>
        <dt>Revision</dt><dd>{job.revision}</dd>
        <dt>Event seq</dt><dd>{job.cursor}</dd>
        <dt>自動寫回受理政策</dt><dd>{job.writebackOptOut === true ? '本次不寫回' : job.writebackOptOut === false ? '沿用全域政策' : '未提供'}{job.writebackReason ? ` · ${job.writebackReason}` : ''}（非寫回結果）</dd>
        <dt>診斷資料</dt><dd>{job.diagnosticsStatus ?? '未提供'}</dd>
      </dl>
      {job.progress && <section aria-label="任務進度">
        <h3>已終止步驟 {job.progress.completed} / {job.progress.known}</h3>
        <p className="muted small">{job.progress.expansionFinal ? '分支展開已結束' : '可能繼續展開步驟'}；終止包含失敗與取消，非成功率或模型百分比。</p>
        {job.progress.stateCounts && <p className="small">{Object.entries(job.progress.stateCounts).filter(([,n]) => n > 0).map(([state,n]) => `${state}: ${n}`).join(' · ')}</p>}
        {job.progress.activeStepIds && <p className="small">執行中或取消確認中的步驟：{job.progress.activeStepIds.length}</p>}
      </section>}
      {job.aiCapabilities && <section><h3>AI 處理能力</h3><dl>{Object.entries(job.aiCapabilities).map(([name,state]) => <div key={name}><dt>{name}</dt><dd>{state}</dd></div>)}</dl></section>}
      {job.post && <Link href={'/posts/' + encodeURIComponent(job.post.instanceId) + '/' + encodeURIComponent(job.post.postId)}>檢視已儲存圖片</Link>}
      {(job.partial || job.outcome === 'partial') && <Notice>部分結果：{job.missingEvidence.join(', ') || '後端回報部分成功'}；不代表原圖儲存失敗。</Notice>}
      <div className="button-row">
        <button className="button" disabled={blocked || job.state !== 'failed' || ['uncertain','unresolved'].includes(job.storageState ?? '')} onClick={() => void action('retry')}>{t.retry}</button>
        <button className="button" disabled={blocked || !['pending','queued','running','retry_wait','cancel_requested'].includes(job.state)} onClick={() => void action('cancel')}>{t.cancel}</button>
      </div>
      {job.branches && job.branches.length > 0 && <section><h3>動態分支</h3><ul>{job.branches.map((branch) => <li key={branch.stepId}>{branch.step} · {branch.outcome} · {branch.childCount} children{branch.childrenOptional ? ' · optional' : ''}</li>)}</ul></section>}
      <h3>處理步驟</h3>
      <ol className="step-list">{(job.steps ?? []).map((step, index) => <StepRow key={step.id ?? `legacy-${index}`} step={step} active={job.progress?.activeStepIds?.includes(step.id ?? '') ?? ['running','cancel_requested'].includes(step.state)} />)}</ol>
      <p className="muted small">執行階段是當次 Attempt 最後觀測到的檢查點；HTTP 傳送／等待不代表已開始模型推論。</p>
    </div>}</div>
    {job?.failureHistoryAvailable && <section className="panel panel-body">
      <div className="button-row"><h2>失敗紀錄</h2><button className="button" aria-expanded={showFailures} onClick={() => setShowFailures((v) => !v)}>{showFailures ? '收合' : '展開'}</button></div>
      {showFailures && <FailureHistory api={api} id={id} />}
    </section>}
  </>;
}
function StepRow({ step, active }: { step: JobStep; active: boolean }) {
  const e = step.execution;
  return <li>
    <div><strong>{step.name}</strong> <Badge>{step.state}</Badge> {active && <small>Active</small>}</div>
    <small>Attempt {step.attempts}{step.dispatchGeneration === null ? '' : ` · generation ${step.dispatchGeneration}`}{step.optional ? ' · optional' : ''}{step.errorCode ? ` · ${step.errorCode}` : ''}</small>
    {step.profileId && <small>Profile: {step.profileId}</small>}
    {step.parentStepId && <small>Fan-out: {step.branchKey ?? step.parentStepId}</small>}
    {step.blockedReason && <small>等待原因：{step.blockedReason === 'waiting_for_provider_capacity' ? '等待 Provider 容量／預算（尚未計入失敗重試）' : step.blockedReason}{step.blockedSince ? ` · ${step.blockedSince}` : ''}</small>}
    {step.capacityDeferrals !== null && <small>容量延後 {step.capacityDeferrals} 次 · 已用重試額度 {step.retryBudgetUsed ?? '—'}</small>}
    {step.errorClass && <small>Failure class: {step.errorClass}</small>}
    {e ? <details><summary>{active ? '目前觀測階段' : '最後觀測階段'}：{e.phase ? phaseLabel(e.phase) : '未知'}{e.progress ? ` · ${e.progress.completed}/${e.progress.total} items` : ''}</summary>
      <dl>
        <dt>Step ID</dt><dd>{step.id ?? '未提供'}</dd>
        <dt>Worker role</dt><dd>{e.workerRole ?? '未提供'}</dd>
        <dt>First checkpoint</dt><dd>{e.firstCheckpointAt ?? '未提供'}</dd>
        <dt>Phase observed at</dt><dd>{e.phaseObservedAt ?? '未提供'}</dd>
        <dt>Phase event seq</dt><dd>{e.phaseEventSeq ?? '未提供'}</dd>
        <dt>Recorded provider requests</dt><dd>{e.providerRequestCount}</dd>
      </dl>
      {e.provider && <ProviderDetails provider={e.provider} />}
    </details> : <small className="muted">未取得此 Attempt 的執行診斷。</small>}
  </li>;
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
        <div><strong>{failure.code}</strong><small>{failure.failureClass} · {failure.category}</small></div>
        <div><small>Step {failure.stepId} · attempt {failure.attempt}</small><small>{failure.occurredAt ?? '時間未提供'}</small></div>
        <div><small>Next: {failure.nextAction} · retryable: {String(failure.retryable)}</small><small>{failure.nextRetryAt ?? ''}</small>{failure.traceId && <small>Trace {failure.traceId}</small>}</div>
      </li>)}</ol>}
      <div className="button-row"><button className="button" disabled={after === null} onClick={() => setAfter(null)}>第一頁</button><button className="button" disabled={result.data.nextAfter === null} onClick={() => setAfter(result.data.nextAfter)}>下一頁</button></div>
    </>}
  </>;
}
