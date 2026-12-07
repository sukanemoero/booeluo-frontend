import { useCallback, useState } from 'react';
import { t } from '../../shared/text.ts';
import { useRequest } from '../../shared/use-request.ts';
import { Link } from '../../shared/navigation.tsx';
import { Badge, EmptyState, Loading, Notice, OfflineState, PageHeader } from '../../shared/ui/common.tsx';
import type { JobsAPI, JobState } from './contract.ts';
export function JobsPage({ api, limit }: {
  api: JobsAPI;
  limit: number;
}) {
  const [state, setState] = useState<JobState | 'all'>('all');
  const result = useRequest(useCallback((signal: AbortSignal) => api.listJobs({ limit, ...(state !== 'all' ? { state } : {}) }, { signal }), [api, limit, state]));
  const states = ['queued', 'running', 'blocked', 'failed', 'succeeded'] as const;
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
          {job.steps.length} steps
        </span>
      </li>)}</ul>}
    </section>
    <Notice>{t.jobHelp}</Notice>
  </>;
}
export function JobDetailPage({ api, id }: {
  api: JobsAPI;
  id: string;
}) {
  const result = useRequest(useCallback((signal: AbortSignal) => api.getJob(id, { signal }), [api, id]));
  return <>
    <Link className="text-link back-link" href="/jobs">{t.jobs}</Link>
    <PageHeader eyebrow="PROCESSING / JOB DETAIL" title={id} description={t.jobHelp} />
    <div className="panel">{result.phase === 'loading' ? <Loading /> : result.phase === 'error' ? <OfflineState error={result.error} retry={result.refresh} /> : <div className="panel-body">
      <Badge>{result.data.state}</Badge>
      <dl>
        <dt>Stored</dt>
        <dd>{String(result.data.imageStored)}</dd>
        <dt>Revision</dt>
        <dd>{result.data.revision}</dd>
      </dl>
      <ol className="step-list">{result.data.steps.map((step) => <li key={step.name}>
        <strong>{step.name}</strong>
        <Badge>{step.state}</Badge>
        <small>
          {step.attempts} attempts
        </small>
      </li>)}</ol>
    </div>}</div>
  </>;
}
