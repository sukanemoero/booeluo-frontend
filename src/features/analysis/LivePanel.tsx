import { useCallback } from 'react';
import type { PostRef } from '../../core/contracts.ts';
import { useRequest } from '../../shared/use-request.ts';
import { Badge, EmptyState, Loading, OfflineState } from '../../shared/ui/common.tsx';
import type { LiveAnalysisRead } from './live.ts';
export function LiveAnalysisPanel({ api, post }: { api: LiveAnalysisRead; post: PostRef }) {
  const { instanceId, postId } = post;
  const result = useRequest(useCallback((signal: AbortSignal) => api.read({ instanceId, postId }, { signal }), [api,instanceId,postId]));
  return <section className="panel">{result.phase === 'loading' ? <Loading /> : result.phase === 'error' ? <OfflineState error={result.error} retry={result.refresh} /> : <div className="panel-body">
    <h2>已取得的分析證據</h2>
    {!result.data.assetId ? <EmptyState title="尚無 Processing 資產" description="此圖片仍可瀏覽，尚未建立可讀取的分析連結。" /> : <>
      <p className="muted small">Asset {result.data.assetId} · revision {result.data.revision}</p>
      <p>{result.data.snapshot ? `Snapshot v${result.data.snapshot.version} · ${result.data.snapshot.policy}` : '尚未取得語意快照'}</p>
      {result.data.observations.length === 0 ? <EmptyState title="目前沒有已回報證據" description="這不代表 AI 分析已完成。" /> : <ul className="data-list">{result.data.observations.map((o) => <li key={o.id}><span><strong>{o.text}</strong><small>{o.kind} · {o.source} · {o.sourceRef}</small>{o.score !== null && <small>{o.scoreKind}: {o.score}</small>}</span><Badge>{o.lifecycle}</Badge></li>)}</ul>}
    </>}
    <p className="muted small">此頁只讀取後端保存的證據，不會自動觸發模型請求，也不會將模型建議標記為人工確認。</p>
  </div>}</section>;
}
