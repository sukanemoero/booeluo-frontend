import { useCallback } from 'react';
import type { PostRef } from '../../core/contracts.ts';
import { t } from '../../shared/text.ts';
import { Badge, EmptyState, Loading, OfflineState } from '../../shared/ui/common.tsx';
import { useRequest } from '../../shared/use-request.ts';
import type { AnalysisAPI } from './contract.ts';
export function AnalysisPanel({ api, post }: {
  api: AnalysisAPI;
  post: PostRef;
}) {
  const { instanceId, postId } = post;
  const result = useRequest(useCallback((signal: AbortSignal) => api.getAnalysis({ instanceId, postId }, { signal }), [api, instanceId, postId]));
  return <section className="panel">{result.phase === 'loading' ? <Loading /> : result.phase === 'error' ? <OfflineState error={result.error} retry={result.refresh} /> : <div className="panel-body">
    <h2>{t.evidence}</h2>
    <Badge>{result.data.state}</Badge>
    <p>{result.data.caption ?? '—'}</p>
    {result.data.observations.length === 0 ? <EmptyState /> : <ul className="data-list">{result.data.observations.map((o) => <li key={o.id}>
      <span>
        {o.value}
        <small>
          {o.provenance} /
          {o.profileId ?? '—'}
        </small>
      </span>
      <Badge>{o.review}</Badge>
    </li>)}</ul>}
  </div>}</section>;
}
