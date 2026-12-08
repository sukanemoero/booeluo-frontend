import { useCallback, useEffect, useState } from 'react';
import { t } from '../../shared/text.ts';
import { useRequest } from '../../shared/use-request.ts';
import { Link } from '../../shared/navigation.tsx';
import { Badge, EmptyState, Loading, Notice, OfflineState, PageHeader } from '../../shared/ui/common.tsx';
import { safeError } from '../../core/errors.ts';
import type { JobsAPI, JobEvents, JobState, JobStreamStatus } from './contract.ts';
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
        <Badge>{job.state}</Badge>
        <span>
          {job.plan}
        </span>
      </li>)}</ul>}
    </section>
    <Notice>{t.jobHelp}</Notice>
  </>;
}
export function JobDetailPage({ api, events, id }: { api: JobsAPI; events: JobEvents; id: string }) {
  const result = useRequest(useCallback((signal: AbortSignal) => api.getJob(id, { signal }), [api, id]));
  const { refresh } = result;
  const [epoch, setEpoch] = useState(0);
  const [stream, setStream] = useState<JobStreamStatus>('connecting');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (timer !== undefined) return;
      timer = setTimeout(() => { timer = undefined; refresh(); }, 300);
    };
    let unsubscribe: (() => void) | undefined;
    try { unsubscribe = events.subscribe({ jobId: id, afterCursor: null }, schedule, setStream); }
    catch { setStream('closed'); }
    return () => { unsubscribe?.(); if (timer !== undefined) clearTimeout(timer); };
  }, [events, id, epoch, refresh]);
  async function action(name: 'retry' | 'cancel') {
    setBusy(true); setNotice('');
    try {
      const outcome = await (name === 'retry' ? api.requestRetry(id) : api.requestCancel(id));
      setNotice(outcome.kind === 'confirmed' ? '已收到後端回應，重新查詢任務狀態。' : '結果未知，先重新查詢，不會自動重送。');
    } catch (error) { setNotice(safeError(error).message); }
    finally { setBusy(false); refresh(); setEpoch((v) => v + 1); }
  }
  return <>
    <Link className="text-link back-link" href="/jobs">{t.jobs}</Link>
    <PageHeader eyebrow="PROCESSING / JOB DETAIL" title={id} description={t.jobHelp} action={<button className="button" onClick={() => { refresh(); setEpoch((v) => v + 1); }}>{t.refresh}</button>} />
    <p className="muted small">事件串流：{stream}</p>
    {notice && <Notice>{notice}</Notice>}
    <div className="panel">{result.phase === 'loading' ? <Loading /> : result.phase === 'error' ? <OfflineState error={result.error} retry={refresh} /> : <div className="panel-body">
      <Badge>{result.data.state}</Badge>
      <dl>
        <dt>Execution plan</dt><dd>{result.data.plan}</dd>
        <dt>安全掃描</dt><dd>{result.data.securityState ?? '未取得'}</dd>
        <dt>永久儲存</dt><dd>{result.data.storageState ?? '未取得'}</dd>
        <dt>AI</dt><dd>{result.data.aiState ?? '未取得'}</dd>
        <dt>Revision</dt><dd>{result.data.revision}</dd>
        <dt>Event seq</dt><dd>{result.data.cursor}</dd>
      </dl>
      {result.data.post && <Link href={'/posts/' + encodeURIComponent(result.data.post.instanceId) + '/' + encodeURIComponent(result.data.post.postId)}>檢視已儲存圖片</Link>}
      {result.data.partial && <Notice>部分結果：{result.data.missingEvidence.join(', ') || '後端回報部分成功'}</Notice>}
      <div className="button-row">
        <button className="button" disabled={busy || result.data.state !== 'failed' || ['uncertain','unresolved'].includes(result.data.storageState ?? '')} onClick={() => void action('retry')}>{t.retry}</button>
        <button className="button" disabled={busy || !['pending','queued','running','retry_wait','cancel_requested'].includes(result.data.state)} onClick={() => void action('cancel')}>{t.cancel}</button>
      </div>
      <ol className="step-list">{(result.data.steps ?? []).map((step) => <li key={step.name}>
        <strong>{step.name}</strong><Badge>{step.state}</Badge><small>{step.attempts} attempts {step.errorCode ?? ''}</small>
      </li>)}</ol>
    </div>}</div>
  </>;
}
