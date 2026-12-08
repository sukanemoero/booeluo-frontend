import { useCallback, useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link, useNavigate } from '../../shared/navigation.tsx';
import { useRequest } from '../../shared/use-request.ts';
import { t } from '../../shared/text.ts';
import { Badge, EmptyState, Loading, OfflineState, PageHeader } from '../../shared/ui/common.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import type { PostRef } from '../../core/contracts.ts';
import type { LibraryAPI, PostSort, Tag } from './contract.ts';
import { postSorts, validateNativeTags } from './live.ts';
import { MetadataEditor } from './MetadataEditor.tsx';
import { safeError } from '../../core/errors.ts';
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
  const [sort, setSort] = useState<PostSort>('newest');
  const [searchError,setSearchError]=useState('');
  const [suggestions,setSuggestions]=useState<readonly Tag[]>([]);
  const term=draft.split(/\s+/).at(-1) ?? '';
  useEffect(()=>{
    setSuggestions([]); const prefix=term.replace(/^[-~]/,'');
    if(favorites || !prefix || /[:*?]/.test(prefix) || new TextEncoder().encode(prefix).length>100) return;
    const ctrl=new AbortController();
    const timer=setTimeout(()=>{void api.listTags({search:prefix,limit:8},{signal:ctrl.signal}).then(r=>{if(!ctrl.signal.aborted)setSuggestions(r.items);},()=>{});},250);
    return ()=>{clearTimeout(timer);ctrl.abort();};
  },[api,term,favorites]);
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [page, setPage] = useState(1);
  const result = usePosts(api, tags, sort, limit, favorites, String(page));
  function submit(event: FormEvent) { event.preventDefault(); try { const q=validateNativeTags(draft);setSearchError('');setPage(1);navigate(`${favorites ? '/favorites' : '/posts'}${q ? `?tags=${encodeURIComponent(q)}` : ''}`); } catch(e){setSearchError(safeError(e).message);} }
  return <>
    <PageHeader eyebrow="LIBRARY" title={favorites ? t.favorites : t.posts} description={t.noDataHelp} action={canUpload ? <Link className="button primary" href="/upload">
      <Icon name="upload" />
      {t.addFiles}
    </Link> : null} />

    <form className="toolbar" onSubmit={submit}>
      <label className="search-field">
        <Icon name="search" />
        <span className="sr-only">{t.nativeSearch}</span>
        <input aria-label={t.nativeSearch} maxLength={1024} placeholder={t.searchPlaceholder} value={draft} onChange={(e) => setDraft(e.target.value)} />
      </label>
      <button className="button" type="submit">{t.submitSearch}</button>
      <label className="sr-only" htmlFor="post-order">Sort</label>
      <select id="post-order" value={sort} onChange={(e) => { setPage(1); const next=postSorts.find(v=>v===e.target.value);if(next)setSort(next); }}>
        <option value="newest">{t.newest}</option>
        <option value="oldest">{t.oldest}</option>
        <option value="score">高評分</option><option value="score_asc">低評分</option><option value="mpixels">高解析度</option><option value="mpixels_asc">低解析度</option><option value="landscape">橫向</option><option value="portrait">直向</option><option value="change">更新時間升冪</option><option value="change_desc">更新時間降冪</option><option value="random">隨機</option>
      </select>
      <div className="segmented">
        <button type="button" aria-pressed={view === 'grid'} aria-label={t.grid} onClick={() => setView('grid')}><Icon name="grid" /></button>
        <button type="button" aria-pressed={view === 'list'} aria-label={t.list} onClick={() => setView('list')}><Icon name="jobs" /></button>
      </div>
    </form>

    {searchError&&<p role="alert">{searchError}</p>}
    {suggestions.length>0&&<div className="button-row" aria-label="標籤建議">{suggestions.map(tag=><button key={tag.name} type="button" className="button small-button" onClick={()=>{const prefix=/^[-~]/.exec(term)?.[0]??'';setDraft(draft.slice(0,draft.length-term.length)+prefix+tag.name+' ');setSuggestions([]);}}>{tag.name} ({tag.postCount??'—'})</button>)}</div>}
    <p className="muted small">支援原生標籤、-排除、萬用字元與合法 metatags；排序與分頁使用獨立控制。隨機排序不保證跨頁順序。</p>
    <div className="section-meta">
      <span>{tags ? `# ${tags}` : t.all}</span>
      <span>{result.phase === 'success' ? `${result.data.total ?? '—'} posts · 第 ${page} 頁` : '— posts'}</span>
    </div>

    <div className="panel gallery-panel">{result.phase === 'loading' ? <Loading /> : result.phase === 'error' ? <OfflineState error={result.error} retry={result.refresh} /> : result.data.items.length === 0 ? <EmptyState /> : <div className={`post-results ${view}`}>{result.data.items.map((post) => <Link className="post-card" key={`${post.ref.instanceId}:${post.ref.postId}`} href={`/posts/${encodeURIComponent(post.ref.instanceId)}/${encodeURIComponent(post.ref.postId)}`}>
      <div className="post-placeholder">{post.media?.preview ? <img className="live-thumbnail" src={post.media.preview} alt={'#' + post.ref.postId} loading="lazy" /> : <Icon name="image" />}</div>
      <strong>#
        {post.ref.postId}
      </strong>
      <span className="muted">{post.tags.join(' ') || '—'}</span>
    </Link>)}</div>}</div>

    {result.phase === 'success' && <div className="toolbar"><button className="button" disabled={page === 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>上一頁</button><span>第 {page} 頁</span><button className="button" disabled={!result.data.nextCursor || page >= 1000} onClick={() => setPage((p) => p + 1)}>下一頁</button></div>}
    <footer className="page-footnote">
      <span>{t.privacy}</span>
      <span>資料以後端授權回應為準</span>
    </footer>
  </>;
}
export function PostDetailPage({ api, refId, analysis }: {
  api: LibraryAPI;
  refId: PostRef;
  analysis?: ReactNode;
}) {
  const [tab, setTab] = useState<'overview' | 'analysis'>('overview');
  const [original,setOriginal]=useState(false);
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
        {result.data.media?.sample || result.data.media?.preview || result.data.media?.original ? <img className="live-original" src={(original?result.data.media.original:null) ?? result.data.media.sample ?? result.data.media.preview ?? result.data.media.original ?? undefined} alt={'#' + refId.postId} /> : <><Icon name="image" /><p>沒有可讀取的授權圖片</p></>}
        {result.data.media?.original && <button type="button" className="button" onClick={()=>setOriginal(v=>!v)}>{original?'適應視窗 / Sample':'顯示原始解析度'}</button>}
        {result.data.media?.original && <a className="button" href={result.data.media.original} target="_blank" rel="noreferrer">開啟原圖</a>}
      </div>
      <section className="panel detail-metadata">
        <h2>{t.details}</h2>
        <dl>
          <dt>{t.tags}</dt>
          <dd>{result.data.tags.length ? result.data.tags.map(tag=><span key={tag}><Link href={`/posts?tags=${encodeURIComponent(tag)}`}>{tag}</Link>{result.data.tagTypes?.[tag]?` (${result.data.tagTypes[tag]})`:''} · </span>) : '—'}</dd>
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
        {result.data.asset && <div className="button-row"><Link href={`/asset/${result.data.asset.assetId}?revision=${result.data.asset.contentRevision}`}>Asset Detail</Link><Link href={`/search?asset=${result.data.asset.assetId}&revision=${result.data.asset.contentRevision}`}>相似圖片</Link></div>}
        <MetadataEditor key={`${result.data.ref.postId}:${result.data.change ?? 'unknown'}`} api={api} post={result.data} reload={result.refresh}/>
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
  const [order,setOrder]=useState<'count'|'name'|'date'>('count');
  const result = useRequest(useCallback((signal: AbortSignal) => api.listTags({ limit, search: query,order }, { signal }), [api, limit, query,order]));
  return <>
    <PageHeader eyebrow="LIBRARY / TAGS" title={t.tags} description={t.advancedUnavailable} />
    <form className="toolbar" onSubmit={(event) => { event.preventDefault(); setQuery(draft); }}>
      <label className="search-field">
        <Icon name="search" />
        <span className="sr-only">{t.tags}</span>
        <input aria-label={t.tags} value={draft} maxLength={200} onChange={(event) => setDraft(event.target.value)} />
      </label>
      <select aria-label="標籤排序" value={order} onChange={e=>{const v=e.target.value;if(v==='count'||v==='name'||v==='date')setOrder(v);}}><option value="count">數量</option><option value="name">名稱</option><option value="date">日期</option></select>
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
  const [page,setPage]=useState(1);const [query,setQuery]=useState('');const [draft,setDraft]=useState('');
  const result = useRequest(useCallback((signal: AbortSignal) => api.listPools({ limit, cursor:String(page),search:query }, { signal }), [api, limit,page,query]));
  return <>
    <PageHeader eyebrow="LIBRARY / POOLS" title={t.pools} description="依 Booru 原生 Pool 順序瀏覽。" />
    <form className="toolbar" onSubmit={e=>{e.preventDefault();setPage(1);setQuery(draft);}}><input aria-label="Pool 搜尋" value={draft} maxLength={200} onChange={e=>setDraft(e.target.value)}/><button className="button">搜尋</button></form>
    <div className="panel">{result.phase === 'loading' ? <Loading /> : result.phase === 'error' ? <OfflineState error={result.error} retry={result.refresh} /> : result.data.items.length === 0 ? <EmptyState icon="folder" /> : <ul className="data-list">{result.data.items.map((pool) => <li key={pool.id}>
      <Link href={`/pools/${pool.id}`}>{pool.name}</Link>
      <span>{pool.postCount ?? '—'}</span>
    </li>)}</ul>}</div>
    {result.phase==='success'&&<div className="button-row"><button className="button" disabled={page===1} onClick={()=>setPage(p=>p-1)}>上一頁</button><span>第 {page} 頁</span><button className="button" disabled={!result.data.nextCursor} onClick={()=>setPage(p=>p+1)}>下一頁</button></div>}
  </>;
}
export function PoolDetailPage({api,id}:{api:LibraryAPI;id:string}) {
  const [page,setPage]=useState(1);
  const result=useRequest(useCallback((signal:AbortSignal)=>api.getPool(id,{limit:40,cursor:String(page)},{signal}),[api,id,page]));
  return <><Link href="/pools">返回圖片集</Link><PageHeader eyebrow="LIBRARY / POOL" title={result.data?.name??`Pool ${id}`} description={result.data?.description??'依 Pool 順序'} />
    {result.phase==='loading'?<Loading/>:result.phase==='error'?<OfflineState error={result.error} retry={result.refresh}/>:<><div className="post-results grid">{result.data.posts.items.map(post=><Link className="post-card" key={`${post.ref.instanceId}:${post.ref.postId}`} href={`/posts/${encodeURIComponent(post.ref.instanceId)}/${post.ref.postId}`}><div className="post-placeholder">{post.media?.preview?<img className="live-thumbnail" src={post.media.preview} loading="lazy" alt={`#${post.ref.postId}`}/>:<Icon name="image"/>}</div><strong>#{post.ref.postId}</strong><span>{post.tags.join(' ')}</span></Link>)}</div>{!result.data.posts.items.length&&<EmptyState/>}<div className="button-row"><button className="button" disabled={page===1} onClick={()=>setPage(p=>p-1)}>上一頁</button><span>第 {page} 頁</span><button className="button" disabled={!result.data.posts.nextCursor} onClick={()=>setPage(p=>p+1)}>下一頁</button></div></>}
  </>;
}
export function HistoryPage({ api, limit }: {
  api: LibraryAPI;
  limit: number;
}) {
  const [cursor,setCursor]=useState<string|null>(null);
  const result = useRequest(useCallback((signal: AbortSignal) => api.listHistory({ limit,...(cursor?{cursor}:{}) }, { signal }), [api, limit,cursor]));
  return <>
    <PageHeader eyebrow="LIBRARY / HISTORY" title="上傳歷史" description="後端受理收據及任務狀態；並非完整 Booru 編輯歷史。" />
    <div className="panel">{result.phase === 'loading' ? <Loading /> : result.phase === 'error' ? <OfflineState error={result.error} retry={result.refresh} /> : result.data.items.length === 0 ? <EmptyState icon="clock" /> : <ul className="data-list">{result.data.items.map((entry) => <li key={entry.id}>
      <span>{entry.jobId?<Link href={`/jobs/${entry.jobId}`}>{entry.jobId}</Link>:entry.id}<small>{entry.plan} · {entry.action}</small></span>
      <time dateTime={entry.createdAt}>{entry.createdAt}</time>
    </li>)}</ul>}</div>
    {result.phase==='success'&&<div className="button-row"><button className="button" disabled={!cursor} onClick={()=>setCursor(null)}>第一頁</button><button className="button" disabled={!result.data.nextCursor} onClick={()=>setCursor(result.data.nextCursor)}>下一頁</button></div>}
  </>;
}
