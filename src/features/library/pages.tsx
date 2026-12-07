import { useCallback, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link, useNavigate } from '../../shared/navigation.tsx';
import { useRequest } from '../../shared/use-request.ts';
import { t } from '../../shared/text.ts';
import { Badge, EmptyState, Loading, OfflineState, PageHeader } from '../../shared/ui/common.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import type { PostRef } from '../../core/contracts.ts';
import type { LibraryAPI } from './contract.ts';
import { usePost, usePosts } from './hooks.ts';
export function PostsPage({ api, limit, tags, favorites = false, canUpload }: {
  api: LibraryAPI;
  limit: number;
  tags: string;
  favorites?: boolean;
  canUpload: boolean;
}) {
  const navigate = useNavigate();
  const [draft, setDraft] = useState(tags);
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest');
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const result = usePosts(api, tags, sort, limit, favorites);
  function submit(event: FormEvent) { event.preventDefault(); navigate(`${favorites ? '/favorites' : '/posts'}${draft ? `?tags=${encodeURIComponent(draft.slice(0, 500))}` : ''}`); }
  return <>
    <PageHeader eyebrow="LIBRARY" title={favorites ? t.favorites : t.posts} description={t.noDataHelp} action={canUpload ? <Link className="button primary" href="/upload">
      <Icon name="upload" />
      {t.addFiles}
    </Link> : null} />

    <form className="toolbar" onSubmit={submit}>
      <label className="search-field">
        <Icon name="search" />
        <span className="sr-only">{t.nativeSearch}</span>
        <input aria-label={t.nativeSearch} maxLength={500} placeholder={t.searchPlaceholder} value={draft} onChange={(e) => setDraft(e.target.value)} />
      </label>
      <button className="button" type="submit">{t.submitSearch}</button>
      <label className="sr-only" htmlFor="post-order">Sort</label>
      <select id="post-order" value={sort} onChange={(e) => setSort(e.target.value === 'oldest' ? 'oldest' : 'newest')}>
        <option value="newest">{t.newest}</option>
        <option value="oldest">{t.oldest}</option>
      </select>
      <div className="segmented">
        <button type="button" aria-pressed={view === 'grid'} aria-label={t.grid} onClick={() => setView('grid')}><Icon name="grid" /></button>
        <button type="button" aria-pressed={view === 'list'} aria-label={t.list} onClick={() => setView('list')}><Icon name="jobs" /></button>
      </div>
    </form>

    <div className="section-meta">
      <span>{tags ? `# ${tags}` : t.all}</span>
      <span>{result.phase === 'success' ? `${result.data.total ?? '—'} posts` : '— posts'}</span>
    </div>

    <div className="panel gallery-panel">{result.phase === 'loading' ? <Loading /> : result.phase === 'error' ? <OfflineState error={result.error} retry={result.refresh} /> : result.data.items.length === 0 ? <EmptyState /> : <div className={`post-results ${view}`}>{result.data.items.map((post) => <Link className="post-card" key={`${post.ref.instanceId}:${post.ref.postId}`} href={`/posts/${encodeURIComponent(post.ref.instanceId)}/${encodeURIComponent(post.ref.postId)}`}>
      <div className="post-placeholder"><Icon name="image" /></div>
      <strong>#
        {post.ref.postId}
      </strong>
      <span className="muted">{post.tags.join(' ') || '—'}</span>
    </Link>)}</div>}</div>

    <footer className="page-footnote">
      <span>{t.privacy}</span>
      <span>API contract only / offline</span>
    </footer>
  </>;
}
export function PostDetailPage({ api, refId, analysis }: {
  api: LibraryAPI;
  refId: PostRef;
  analysis?: ReactNode;
}) {
  const [tab, setTab] = useState<'overview' | 'analysis'>('overview');
  const result = usePost(api, refId);
  return <>
    <Link className="text-link back-link" href="/posts">{t.back}</Link>
    <PageHeader eyebrow="POST DETAIL" title={`#${refId.postId}`} description={refId.instanceId} />
    <div className="tabs">
      <button aria-pressed={tab === 'overview'} onClick={() => setTab('overview')}>{t.overview}</button>
      {analysis && <button aria-pressed={tab === 'analysis'} onClick={() => setTab('analysis')}>{t.analysis}</button>}
    </div>
    {tab === 'analysis' ? analysis : result.phase === 'loading' ? <Loading /> : result.phase === 'error' ? <div className="panel"><OfflineState error={result.error} retry={result.refresh} /></div> : <div className="detail-grid">
      <div className="panel media-placeholder">
        <Icon name="image" />
        <p>{t.advancedUnavailable}</p>
      </div>
      <section className="panel detail-metadata">
        <h2>{t.details}</h2>
        <dl>
          <dt>{t.tags}</dt>
          <dd>{result.data.tags.join(', ') || '—'}</dd>
          <dt>{t.rating}</dt>
          <dd>{result.data.rating}</dd>
          <dt>{t.dimensions}</dt>
          <dd>
            {result.data.width ?? '—'} ×
            {result.data.height ?? '—'}
          </dd>
          <dt>{t.source}</dt>
          <dd>{result.data.source ?? '—'}</dd>
        </dl>
        <Badge>{result.data.asset ? 'Asset linked' : 'No processing asset'}</Badge>
      </section>
    </div>}
  </>;
}
export function TagsPage({ api, limit }: {
  api: LibraryAPI;
  limit: number;
}) {
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState('');
  const result = useRequest(useCallback((signal: AbortSignal) => api.listTags({ limit, search: query }, { signal }), [api, limit, query]));
  return <>
    <PageHeader eyebrow="LIBRARY / TAGS" title={t.tags} description={t.advancedUnavailable} />
    <form className="toolbar" onSubmit={(event) => { event.preventDefault(); setQuery(draft); }}>
      <label className="search-field">
        <Icon name="search" />
        <span className="sr-only">{t.tags}</span>
        <input aria-label={t.tags} value={draft} maxLength={200} onChange={(event) => setDraft(event.target.value)} />
      </label>
      <button className="button">{t.submitSearch}</button>
    </form>
    <div className="panel">
      <div className="table-heading">
        <span>{t.name}</span>
        <span>{t.count}</span>
      </div>
      {result.phase === 'loading' ? <Loading /> : result.phase === 'error' ? <OfflineState error={result.error} retry={result.refresh} /> : result.data.items.length === 0 ? <EmptyState icon="tag" /> : <ul className="data-list">{result.data.items.map((tag) => <li key={tag.name}>
        <Link href={`/posts?tags=${encodeURIComponent(tag.name)}`}>{tag.name}</Link>
        <span>{tag.postCount ?? '—'}</span>
      </li>)}</ul>}
    </div>
  </>;
}
export function PoolsPage({ api, limit }: {
  api: LibraryAPI;
  limit: number;
}) {
  const result = useRequest(useCallback((signal: AbortSignal) => api.listPools({ limit }, { signal }), [api, limit]));
  return <>
    <PageHeader eyebrow="LIBRARY / POOLS" title={t.pools} description={t.advancedUnavailable} />
    <div className="panel">{result.phase === 'loading' ? <Loading /> : result.phase === 'error' ? <OfflineState error={result.error} retry={result.refresh} /> : result.data.items.length === 0 ? <EmptyState icon="folder" /> : <ul className="data-list">{result.data.items.map((pool) => <li key={pool.id}>
      <strong>{pool.name}</strong>
      <span>{pool.postCount ?? '—'}</span>
    </li>)}</ul>}</div>
  </>;
}
export function HistoryPage({ api, limit }: {
  api: LibraryAPI;
  limit: number;
}) {
  const result = useRequest(useCallback((signal: AbortSignal) => api.listHistory({ limit }, { signal }), [api, limit]));
  return <>
    <PageHeader eyebrow="LIBRARY / HISTORY" title={t.history} description={t.queueNote} />
    <div className="panel">{result.phase === 'loading' ? <Loading /> : result.phase === 'error' ? <OfflineState error={result.error} retry={result.refresh} /> : result.data.items.length === 0 ? <EmptyState icon="clock" /> : <ul className="data-list">{result.data.items.map((entry) => <li key={entry.id}>
      <span>{entry.action}</span>
      <time dateTime={entry.createdAt}>{entry.createdAt}</time>
    </li>)}</ul>}</div>
  </>;
}
