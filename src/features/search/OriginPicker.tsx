import { ThumbnailImage } from '../../shared/ui/ThumbnailImage.tsx';
import { useCallback, useState } from 'react';
import type { LibraryAPI, Post } from '../library/index.ts';
import { useRequest } from '../../shared/use-request.ts';
import { EmptyState, Loading } from '../../shared/ui/common.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import { isUUID, validRevision } from './presentation.ts';

/** Mounted only after the operator opens the picker. Uses native library reads,
 * not a provider or raw-image upload. A Processing link is not vector readiness. */
export function OriginPicker({ api, onPick, onClose }: { api: LibraryAPI; onPick: (post: Post) => void; onClose: () => void }) {
  const [draft, setDraft] = useState('');
  const [tags, setTags] = useState('');
  const [page, setPage] = useState(1);
  const result = useRequest(useCallback((signal: AbortSignal) => api.listPosts({ tags, sort: 'newest', limit: 24, cursor: String(page) }, { signal }), [api, tags, page]));
  const apply = () => { setPage(1); setTags(draft.trim()); };
  const candidates = (result.data?.items ?? []).filter(post => post.asset && isUUID(post.asset.assetId) && validRevision(post.asset.contentRevision));
  return <section className="search-origin-picker" aria-label="從圖庫選擇來源圖片">
    <div className="search-section-head"><h3>從圖庫選擇</h3><button type="button" className="button" onClick={onClose}>關閉</button></div>
    <div className="search-inline-field">
      <label>原生標籤<input value={draft} maxLength={1024} placeholder="例如 landscape" onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); apply(); } }} /></label>
      <button type="button" className="button" onClick={apply}>篩選圖庫</button>
    </div>
    <p className="muted small">只顯示此頁已關聯 Processing Asset 的 Post；是否具備有效向量仍由後端判定。不傳送圖片或查詢給模型。</p>
    {result.phase === 'loading' ? <Loading /> : result.phase === 'error' ? <div role="alert"><p>{result.error.message}</p><button type="button" className="button" onClick={result.refresh}>重讀圖庫</button></div> : <>
      {candidates.length === 0 ? <EmptyState title="此頁沒有已關聯的圖片" description="可更換標籤或前往下一頁；這不代表整個圖庫沒有可用圖片。" /> : <ul className="search-origin-grid" data-thumbnail-navigation="nested">
        {candidates.map(post => <li key={`${post.ref.instanceId}:${post.ref.postId}`}><button className="search-origin-tile" data-thumbnail-target="" type="button" onClick={() => onPick(post)} aria-label={`使用 Post #${post.ref.postId} 作為搜尋來源`}>
          <div className="post-placeholder thumbnail-frame"><ThumbnailImage className="live-thumbnail" sources={post.status==='deleted'?[]:[post.media?.preview,post.media?.sample]} scope={post.ref.instanceId+':'+post.ref.postId+':'+(post.asset?.contentRevision??post.change??'unknown')} observation={post} loading="lazy" decoding="async" referrerPolicy="no-referrer" alt={`Post #${post.ref.postId}`} fallback={<Icon name="image"/>}/></div>
          <strong>#{post.ref.postId}</strong><span className="muted small">r{post.asset?.contentRevision}</span>
        </button></li>)}
      </ul>}
      <div className="button-row"><button type="button" className="button" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>上一頁</button><span>第 {page} 頁</span><button type="button" className="button" disabled={!result.data.nextCursor || page >= 1000} onClick={() => setPage(p => p + 1)}>下一頁</button></div>
    </>}
  </section>;
}
