import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from '../../shared/navigation.tsx';
import { useRefreshingRequest } from '../../shared/use-request.ts';
import { safeError } from '../../core/errors.ts';
import { createUuidV4 } from '../../core/uuid.ts';
import { PostPreview } from './ContentRating.tsx';
import { partitionSuggestedTags, buildAdoptionDelta } from './tag-adoption.ts';
import { concealContentRating } from './content-rating.ts';
import type { LibraryAPI, Post, ContentRatingDisplay } from './contract.ts';
import './library-tools.css';

// Periodic authorization reads are independent of motion and never fetch media.
const comparisonCheckMs = 15_000;

export function CheckedPreview({
  api,
  id,
  mode,
  zoom = 1,
  x = 50,
  y = 50,
  compare = false,
  onReady,
}: {
  api: LibraryAPI;
  id: string;
  mode: ContentRatingDisplay;
  zoom?: number;
  x?: number;
  y?: number;
  compare?: boolean;
  onReady?: (ready: boolean) => void;
}) {
  const post = useRefreshingRequest(
    useCallback(
      (signal: AbortSignal) => api.getPost({ instanceId: 'core', postId: id }, { signal }),
      [api, id],
    ),
  );
  const [failed, setFailed] = useState(false);
  const data = post.phase === 'success' ? post.data : null;
  const visible =
    !!data &&
    data.ref.instanceId === 'core' &&
    data.ref.postId === id &&
    data.status !== 'deleted' &&
    !concealContentRating(data.nsfw, mode, data.rating);
  useEffect(() => {
    if (!compare || !visible || failed || post.checking) return;
    const timer = window.setTimeout(post.refresh, comparisonCheckMs);
    return () => window.clearTimeout(timer);
  }, [compare, visible, failed, post.checking, post.refresh]);
  useEffect(() => {
    onReady?.(visible && !failed);
    return () => onReady?.(false);
  }, [visible, failed, onReady]);
  if (post.phase === 'loading') return <span>查證中…</span>;
  if (!visible || failed) return <span>圖片目前不可讀或已遮蔽</span>;
  const src = compare ? (data.media?.original ?? data.media?.preview) : data.media?.preview;
  if (!src) return <span>未提供圖片</span>;
  return compare ? (
    <img
      alt={'比較圖片 #' + id}
      src={src}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      style={{ transform: 'scale(' + zoom + ')', transformOrigin: x + '% ' + y + '%' }}
    />
  ) : (
    <Link href={'/posts/core/' + id} className="ux-preview">
      <PostPreview post={data} ratingDisplay={mode} />
      <span>#{id}</span>
    </Link>
  );
}

export function Compare({
  api,
  ids,
  mode,
  close,
}: {
  api: LibraryAPI;
  ids: readonly string[];
  mode: ContentRatingDisplay;
  close: () => void;
}) {
  const [zoom, scale] = useState(1),
    [x, panX] = useState(50),
    [y, panY] = useState(50),
    [side, setSide] = useState(0);
  const [epoch, bump] = useState(0);
  const [hidden, setHidden] = useState(() => document.hidden);
  useEffect(() => {
    const refresh = () => bump((n) => n + 1);
    const visibility = () => setHidden(document.hidden);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);
  return (
    <section className="panel panel-body" aria-label="同步比較">
      <div className="toolbar">
        <strong>同步比較</strong>
        <label>
          縮放{' '}
          <input
            type="range"
            min="1"
            max="8"
            step=".1"
            value={zoom}
            onChange={(e) => scale(Number(e.target.value))}
          />
        </label>
        <label>
          水平 <input type="range" value={x} onChange={(e) => panX(Number(e.target.value))} />
        </label>
        <label>
          垂直 <input type="range" value={y} onChange={(e) => panY(Number(e.target.value))} />
        </label>
        <button type="button" className="button ux-swap" onClick={() => setSide(1 - side)}>
          切換至 {side === 0 ? 'B' : 'A'}
        </button>
        <button type="button" className="button" onClick={close}>
          結束比較
        </button>
      </div>
      <div className="ux-compare">
        {ids.map((id, i) => (
          <figure key={id + ':' + epoch} data-current={side === i}>
            <figcaption>
              {i ? 'B' : 'A'} · #{id}
            </figcaption>
            <div>
              {!hidden && <CheckedPreview api={api} id={id} mode={mode} compare zoom={zoom} x={x} y={y} />}
            </div>
          </figure>
        ))}
      </div>
    </section>
  );
}

export function BatchSelection({
  api,
  ids,
  render,
}: {
  api: LibraryAPI;
  ids: readonly string[];
  render: (ids: readonly string[]) => ReactNode;
}) {
  const [accepted, setAccepted] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function check() {
    if (!api.getNativeMediaLink || busy) return;
    const ctrl = new AbortController();
    pending.current = ctrl;
    setBusy(true);
    setAccepted(null);
    const eligible: string[] = [];
    for (const postId of ids) {
      if (ctrl.signal.aborted) return;
      try {
        const link = await api.getNativeMediaLink({ instanceId: 'core', postId }, { signal: ctrl.signal });
        if (link.postId === postId && (link.state === 'unlinked' || link.analysisReady)) eligible.push(postId);
      } catch {
        /* Lack of evidence never admits an image. */
      }
    }
    if (!ctrl.signal.aborted) {
      setAccepted(eligible);
      setBusy(false);
    }
  }
  return (
    <section aria-label="批次資格">
      <button className="button" disabled={busy || !ids.length} onClick={() => void check()}>
        {busy ? '正在確認…' : '檢查批次分析資格'}
      </button>
      {accepted && (
        <>
          <p role="status">
            已選 {ids.length} 張，可繼續 {accepted.length} 張，略過 {ids.length - accepted.length}{' '}
            張。送出時會再查證版本和授權。
          </p>
          {accepted.length > 0 && render(accepted)}
        </>
      )}
    </section>
  );
}

export function AdoptTags({
  api,
  post,
  tags,
  version,
  reload,
}: {
  api: LibraryAPI;
  post: Post;
  tags: string[];
  version: string;
  reload: () => void;
}) {
  const { adoptable, existing, invalid } = partitionSuggestedTags(post.tags, tags);
  const [selected, select] = useState(new Set<string>());
  const [message, notify] = useState('');
  const [locked, lock] = useState(false);
  const task = useRef<AbortController | null>(null);
  useEffect(() => () => task.current?.abort(), []);
  async function save() {
    if (!api.getNativeMediaLink || task.current || !post.tagDigest || locked) return;
    const ctrl = new AbortController();
    task.current = ctrl;
    const ctx = { signal: ctrl.signal };
    lock(true);
    try {
      const link = await api.getNativeMediaLink(post.ref, ctx);
      const snap = link.snapshot;
      const addTags = buildAdoptionDelta(
        version,
        snap ? snap.id + ':' + snap.version : '',
        adoptable,
        selected,
      );
      if (!addTags?.length || ctrl.signal.aborted) {
        notify('分析快照已變更，請重新查證。');
        return;
      }
      const outcome = await api.updateMetadata(
        post.ref,
        { addTags, removeTags: [], expectedTagDigest: post.tagDigest, idempotencyKey: createUuidV4() },
        ctx,
      );
      if (ctrl.signal.aborted) return;
      if (outcome.kind === 'confirmed') reload();
      else notify('寫入結果待查證，請重新讀取。');
    } catch (e) {
      if (!ctrl.signal.aborted) notify(safeError(e).message + ' 請重新查證。');
    }
  }
  if (!tags.length) return null;
  return (
    <fieldset disabled={locked}>
      <legend>選擇要加入圖庫的標籤</legend>
      <p>
        已有 {existing.length} 個 · 格式不符 {invalid.length} 個
      </p>
      {adoptable.map((tag) => (
        <label key={tag}>
          <input
            type="checkbox"
            checked={selected.has(tag)}
            onChange={(e) => {
              const next = new Set(selected);
              if (e.target.checked) next.add(tag);
              else next.delete(tag);
              select(next);
            }}
          />
          {tag}{' '}
        </label>
      ))}
      <button
        className="button"
        disabled={!post.tagDigest || !selected.size || selected.size > 64}
        onClick={() => void save()}
      >
        加入勾選的 {selected.size} 個標籤
      </button>
      <p role="status">{message}</p>
    </fieldset>
  );
}

export function FavoriteAction({ api, post, reload }: { api: LibraryAPI; post: Post; reload: () => void }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function save() {
    if (pending.current || post.isFavorite == null) return;
    const ctrl = new AbortController();
    pending.current = ctrl;
    setBusy(true);
    try {
      const outcome = await api.setFavorite(post.ref, { favorite: !post.isFavorite }, { signal: ctrl.signal });
      if (ctrl.signal.aborted) return;
      if (outcome.kind === 'confirmed') reload();
      else setFailed(true);
    } catch {
      if (!ctrl.signal.aborted) setFailed(true);
    }
  }
  if (failed)
    return (
      <button className="button small-button" onClick={reload}>
        收藏待查證，重新讀取
      </button>
    );
  return (
    <button
      className="button small-button"
      aria-pressed={post.isFavorite ?? false}
      disabled={busy}
      onClick={() => void save()}
    >
      {post.isFavorite ? '取消收藏' : '收藏'}
    </button>
  );
}
