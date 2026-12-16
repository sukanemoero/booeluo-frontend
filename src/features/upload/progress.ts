import { apiPath } from '../../infrastructure/http/client.ts';
import { phaseLabel } from '../../core/processing.ts';
import type { QueueItem } from './queue-model.ts';
export type TrackState = 'waiting' | 'active' | 'done' | 'warning' | 'failed' | 'disabled' | 'unknown';
export type Track = Readonly<{ id: string; label: string; state: TrackState; raw: string; percent?: number }>;
const names: Record<string, string> = { ingest: '入庫', ingestion: '入庫', attributes: '影像屬性', metadata: '來源資訊', vision: '視覺分析', embed_image: '影像向量', embedding: '向量化', embed_region: '區域向量', embed_semantic: '語意向量', embed_affective: '氛圍向量', embed_subject: '主體向量', embed_enriched: '圖文融合向量', region_detect: '區域辨識', region_analyze: '區域分析', compare_select: '比較候選', compare_pair: '圖片比較', index: '索引', snapshot: '快照', regions: '區域辨識', compare: '比較', rerank: '重新排序' };
export function trackState(value: string): TrackState {
  if (['passed','stored','succeeded','staged','transferred','duplicate'].includes(value)) return 'done';
  if (['running','transferring','scanning','validating'].includes(value)) return 'active';
  if (['blocked','retry_wait','needs_reconciliation','partial','acceptance_unknown','cancel_requested','paused'].includes(value) || value.startsWith('blocked_')) return 'warning';
  if (['failed','transfer_failed','client_rejected','rejected'].includes(value) || value.startsWith('rejected_')) return 'failed';
  if (['disabled','canceled','superseded','missing'].includes(value)) return 'disabled';
  if (['awaiting_confirmation','local_queued','not_accepted','not_checked','not_started','queued','pending'].includes(value)) return 'waiting';
  return 'unknown';
}
export function uploadTracks(item: Pick<QueueItem, 'transfer' | 'acceptance' | 'security' | 'ingestion' | 'ai' | 'bytesTotal' | 'bytesSent'>): readonly Track[] {
  const t = (id: string, label: string, raw: string): Track => ({ id, label, raw, state: trackState(raw) });
  const transfer = t('transfer','傳輸',item.transfer);
  const total = item.bytesTotal; const sent = item.bytesSent;
  const pct = item.transfer === 'transferring' && typeof total === 'number' && Number.isFinite(total) && total > 0 && typeof sent === 'number' && Number.isFinite(sent) ? Math.floor(100 * Math.max(0, Math.min(total, sent)) / total) : undefined;
  const tracks: Track[] = [pct === undefined ? transfer : { ...transfer, percent: pct }, t('acceptance','後端受理',item.acceptance === 'not_accepted' && pct === 100 ? 'running' : item.acceptance), t('security','安全檢查',item.security), t('ingestion','儲存',item.ingestion), t('ai','AI 分析',item.ai)];
  return tracks;
}
export function processingTracks(item: Pick<QueueItem, 'steps'>): readonly Track[] {
  return (item.steps ?? []).map((s,i) => {
    const phase = s.execution?.phase;
    const capacity = s.blockedReason === 'waiting_for_provider_capacity';
    const active = s.state === 'running' || s.state === 'cancel_requested';
    const count = s.execution?.progress;
    const detail = phase ? ` · ${active ? '' : '最後階段：'}${phaseLabel(phase)}${count ? ` (${count.completed}/${count.total} items)` : ''}` : '';
    return { id: s.id ?? `legacy-step-${i}`, label: (names[s.name] ?? s.name) + (capacity ? ' · 等待 Provider 容量' : detail) + (s.errorCode ? ` · ${s.errorCode}` : ''), raw: s.state, state: capacity ? 'waiting' : trackState(s.state) };
  });
}
/** Only request authorized media after observed security and storage evidence. */
export function safePreviewSources(item: Pick<QueueItem, 'security' | 'ingestion' | 'followState' | 'previewAvailable' | 'assetId' | 'post' | 'exactReused' | 'resolvedAssetId' | 'resolvedRevision' | 'storageUncertain'>): string[] {
  if (item.security !== 'passed' || item.followState !== 'observed' || item.storageUncertain) return [];
  const reused = item.exactReused === true && item.ingestion === 'duplicate';
  if (item.ingestion !== 'stored' && !reused) return [];
  const sources: string[] = [];
  const id = reused ? item.resolvedAssetId : item.assetId;
  if ((item.previewAvailable || reused) && id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) && (!reused || (Number.isSafeInteger(item.resolvedRevision) && (item.resolvedRevision ?? 0) > 0))) sources.push(apiPath(`/v1/assets/${id}/media/preview`));
  if (item.post && /^[1-9][0-9]{0,15}$/.test(item.post.postId)) sources.push(apiPath(`/v1/booru/posts/${item.post.postId}/media/preview`));
  // A stored image can have a sample even when its preview derivative is unavailable.
  if (id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) && (!reused || (Number.isSafeInteger(item.resolvedRevision) && (item.resolvedRevision ?? 0) > 0))) sources.push(apiPath(`/v1/assets/${id}/media/sample`));
  if (item.post && /^[1-9][0-9]{0,15}$/.test(item.post.postId)) sources.push(apiPath(`/v1/booru/posts/${item.post.postId}/media/sample`));
  return sources;
}
export function safePreview(item: Parameters<typeof safePreviewSources>[0]): string | null {
  return safePreviewSources(item)[0] ?? null;
}
