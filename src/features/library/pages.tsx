import { FavoritedByPanel } from './FavoritedByPanel.tsx';
import type { FavoritedByAPI } from './favorited-by.ts';
import { ProcessingIndicator,useProcessingSummary,RelatedImages } from '../image-recovery/ui.ts';
import { Suspense, useCallback, useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link, useNavigate } from '../../shared/navigation.tsx';
import { useRequest } from '../../shared/use-request.ts';
import { t } from '../../shared/text.ts';
import { Badge, EmptyState, Loading, OfflineState, PageHeader } from '../../shared/ui/common.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import type { PostRef } from '../../core/contracts.ts';
import type { ContentRatingDisplayProps, LibraryAPI, PostSort, Tag } from './contract.ts';
import { postSorts, validateNativeTags } from './live.ts';
import { MetadataEditor } from './MetadataEditor.tsx';
import { ContentRatingBadge, ContentRatingControl, ConcealedMedia, PostPreview } from './ContentRating.tsx';
import { ContentRatingDetails } from '../../shared/ui/ContentRatingDetails.tsx';
import { concealContentRating } from './content-rating.ts';
import { safeError } from '../../core/errors.ts';
import { usePost, usePosts } from './hooks.ts';
import { TagInspector } from './TagInspector.tsx';
import { galleryTagSummary } from './tag-presentation.ts';
import { PropertyList } from '../../shared/ui/Information.tsx';
import { ErrorBoundary } from '../../shared/ui/ErrorBoundary.tsx';
import { FloatingImageViewer, useImageViewer, ViewerBackLink } from '../image-viewer/ui.ts';
import type { ViewerCollection, ViewerEntry } from '../image-viewer/index.ts';
import { postViewerEntry, postViewerKey } from './viewer-source.ts';
import { DeletionControls, useDeletionRecords } from './DeletionControls.tsx';
import { deletionVisibility, type DeletionController } from './deletion.ts';
import '../../shared/ui/image-inspector.css';
type GallerySize = 'small' | 'medium' | 'large';
function GallerySizeControl({size,onChange}:{size:GallerySize;onChange:(size:GallerySize)=>void}) {
  return <div className="inspector-gallery-controls" aria-label="縮圖大小">{(['small','medium','large'] as const).map((v,i)=><button key={v} type="button" className="button small-button" aria-label={['小縮圖','中縮圖','大縮圖'][i]} aria-pressed={size===v} onClick={()=>onChange(v)}>{['S','M','L'][i]}</button>)}</div>;
}
export function PostsPage({ api, limit, tags, favorites = false, canUpload, initialSize = 'medium', ratingDisplay, onRatingDisplayChange, deletion = null }: {
  api: LibraryAPI;
  limit: number;
  tags: string;
  favorites?: boolean;
  canUpload: boolean;
  initialSize?: GallerySize;
  deletion?: DeletionController|null;
} & ContentRatingDisplayProps) {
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
  const [size,setSize]=useState<GallerySize>(initialSize);
  const [page, setPage] = useState(1);
  const result = usePosts(api, tags, sort, limit, favorites, String(page));
  const viewer=useImageViewer();
  const deleted=useDeletionRecords(deletion);
  const visibility=useCallback((entry:ViewerEntry)=>deletionVisibility(deleted,entry.post,entry.assetId),[deleted]);
  const visiblePosts=result.phase==='success'?result.data.items.filter(post=>post.status!=='deleted'&&deletionVisibility(deleted,post.ref,post.asset?.assetId)!=='deleted'):[];
  const source:ViewerCollection|null=result.phase==='success'?{
    label:'圖庫 · 第 '+page+' 頁',items:visiblePosts.map(post=>postViewerEntry(api,post)),
    previous:sort!=='random'&&page>1?String(page-1):null,next:sort!=='random'?result.data.nextCursor:null,
    ...(sort==='random'?{}:{loadPage:async(cursor:string,signal:AbortSignal)=>{
      const next=await api.listPosts({tags,sort,limit,cursor,...(favorites?{collection:'favorites' as const}:{})},{signal});
      return {items:next.items.map(post=>postViewerEntry(api,post)),previous:Number(cursor)>1?String(Number(cursor)-1):null,next:next.nextCursor};
    }})
  }:null;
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
      {view==='grid'&&<GallerySizeControl size={size} onChange={setSize}/>}
    </form>

    {searchError&&<p role="alert">{searchError}</p>}
    {suggestions.length>0&&<div className="button-row" aria-label="標籤建議">{suggestions.map(tag=><button key={tag.name} type="button" className="button small-button" onClick={()=>{const prefix=/^[-~]/.exec(term)?.[0]??'';setDraft(draft.slice(0,draft.length-term.length)+prefix+tag.name+' ');setSuggestions([]);}}>{tag.name} ({tag.postCount??'—'})</button>)}</div>}
    <p className="muted small">支援原生標籤、-排除、萬用字元與合法 metatags；排序與分頁使用獨立控制。隨機排序不保證跨頁順序。</p>
    <div className="section-meta">
      <span>{tags ? `# ${tags}` : t.all}</span>
      <span>{result.phase === 'success' ? `${result.data.total ?? '—'} posts · 第 ${page} 頁` : '— posts'}</span>
    </div>
    <ContentRatingControl ratingDisplay={ratingDisplay} onRatingDisplayChange={onRatingDisplayChange} />

    <div className="panel gallery-panel">{result.phase === 'loading' ? <Loading /> : result.phase === 'error' ? <OfflineState error={result.error} retry={result.refresh} /> : visiblePosts.length === 0 ? <EmptyState /> : <div className={`post-results ${view} gallery-${size}`}>{visiblePosts.map((post) => <Link className="post-card" key={`${post.ref.instanceId}:${post.ref.postId}`} href={`/posts/${encodeURIComponent(post.ref.instanceId)}/${encodeURIComponent(post.ref.postId)}`} data-viewer-key={postViewerKey(post)} onClick={e=>{if(source)viewer.open(e,source,postViewerKey(post));}}>
      {deletionVisibility(deleted,post.ref,post.asset?.assetId)==='blocked'?<div className="post-placeholder"><p>刪除狀態待查證</p></div>:<PostPreview post={post} ratingDisplay={ratingDisplay} />}
      <strong>#
        {post.ref.postId}
      </strong>
      <ContentRatingBadge summary={post.nsfw} />
      <span className="muted inspector-gallery-tags">{view==='list'?post.tags.join(' ')||'—':galleryTagSummary(post.tags)}</span>
    </Link>)}</div>}</div>

    {result.phase === 'success' && <div className="toolbar"><button className="button" disabled={page === 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>上一頁</button><span>第 {page} 頁</span><button className="button" disabled={!result.data.nextCursor || page >= 1000} onClick={() => setPage((p) => p + 1)}>下一頁</button></div>}
    {viewer.session&&<FloatingImageViewer session={viewer.session} ratingDisplay={ratingDisplay} onClose={viewer.close} onDetail={viewer.openDetail} visibility={visibility} actions={image=><DeletionControls key={image.key} controller={deletion} target={image.post?{ref:image.post,asset:image.asset}:null}/>}/>}
    <footer className="page-footnote">
      <span>{t.privacy}</span>
      <span>資料以後端授權回應為準</span>
    </footer>
  </>;
}
export function PostDetailPage({ api, refId, analysis, ratingDisplay, onRatingDisplayChange, deletion=null, favoritedBy=null }: {
  api: LibraryAPI;
  refId: PostRef;
  analysis?: ReactNode;
  deletion?: DeletionController|null;
  favoritedBy?:FavoritedByAPI|null;
} & ContentRatingDisplayProps) {
  const [tab, setTab] = useState<'tags' | 'analysis' | 'details'>('tags');
  const [analysisStarted,setAnalysisStarted]=useState(false);
  const [original,setOriginal]=useState(false);
  const result = usePost(api, refId);
  const deleted=useDeletionRecords(deletion);
  const deletionBlocked=deletionVisibility(deleted,refId,result.data?.asset?.assetId)!=='visible'||result.data?.status==='deleted';
  const concealed = deletionBlocked || result.phase === 'success' && concealContentRating(result.data.nsfw, ratingDisplay);
  const processing=useProcessingSummary(result.data?.asset?.assetId??null,result.data?.asset?Number(result.data.asset.contentRevision):null,result.phase==='success'&&!deletionBlocked);
  return <>
    <ViewerBackLink className="text-link back-link">{t.back}</ViewerBackLink>
    <PageHeader eyebrow="POST DETAIL" title={`#${refId.postId}`} description={refId.instanceId} action={<div className="button-row">{result.phase==='success'&&!deletionBlocked&&<ProcessingIndicator summary={processing} iconOnly/>}<button type="button" className="button" onClick={result.refresh}>重新讀取</button></div>} />
    <ContentRatingControl ratingDisplay={ratingDisplay} onRatingDisplayChange={onRatingDisplayChange} />
    {result.phase === 'loading' ? <Loading /> : result.phase === 'error' ? <div className="panel"><OfflineState error={result.error} retry={result.refresh} /></div> : <div className="image-workspace"><div className="image-detail-layout">
      <div className="panel image-media">
        {result.data.media?.sample || result.data.media?.preview || result.data.media?.original ? concealed ? <ConcealedMedia /> : <img className={`live-original${original?' image-media-original':''}`} src={(original?result.data.media.original:null) ?? result.data.media.sample ?? result.data.media.preview ?? result.data.media.original ?? undefined} alt={'#' + refId.postId} /> : <><Icon name="image" /><p>沒有可讀取的授權圖片</p></>}
        {!concealed && result.data.media?.original && <button type="button" className="button" onClick={()=>setOriginal(v=>!v)}>{original?'適應視窗 / Sample':'顯示原始解析度'}</button>}
        {!concealed && result.data.media?.original && <a className="button" href={result.data.media.original} target="_blank" rel="noreferrer">開啟原圖</a>}
      </div>
      <section className="panel image-inspector inspector-stack">
        <div className="inspector-heading"><Badge>{result.data.asset?'已關聯 Processing Asset':'尚無 Processing Asset'}</Badge><ContentRatingBadge summary={result.data.nsfw}/><span className="muted small">{result.data.width??'—'} × {result.data.height??'—'}</span></div>
        {!deletionBlocked&&<ProcessingIndicator summary={processing}/>}
         {!deletionBlocked&&result.data.asset&&<RelatedImages key={result.data.asset.assetId+':'+result.data.asset.contentRevision} assetId={result.data.asset.assetId} revision={Number(result.data.asset.contentRevision)}/>}
        {result.data.asset && <div className="button-row"><Link className="button small-button" href={`/asset/${result.data.asset.assetId}?revision=${result.data.asset.contentRevision}`}>Asset 詳細頁</Link><Link className="button small-button" href={`/search?asset=${result.data.asset.assetId}&revision=${result.data.asset.contentRevision}`}>相似圖片</Link></div>}
        <nav className="inspector-tabs" aria-label="圖片資訊分頁"><button type="button" aria-pressed={tab==='tags'} onClick={()=>setTab('tags')}>標籤</button>{analysis&&<button type="button" aria-pressed={tab==='analysis'} onClick={()=>{setAnalysisStarted(true);setTab('analysis');}}>圖片理解</button>}<button type="button" aria-pressed={tab==='details'} onClick={()=>setTab('details')}>詳細資料</button></nav>
        <div hidden={tab!=='tags'}><div className="inspector-stack"><TagInspector tags={result.data.tags} types={result.data.tagTypes}/><ContentRatingDetails summary={result.data.nsfw}/></div></div>
        <div hidden={tab!=='details'} className="inspector-stack"><PropertyList items={[[`Booru ${t.rating}`,result.data.rating],['AI Content Rating',<ContentRatingBadge summary={result.data.nsfw}/>],[t.dimensions,`${result.data.width??'—'} × ${result.data.height??'—'}`],[t.format,result.data.format??'—'],[t.source,result.data.source??'—'],['Post ID',result.data.ref.postId],['Instance',result.data.ref.instanceId],['Change',result.data.change??'—']]}/>{!deletionBlocked&&<><MetadataEditor key={`${result.data.ref.postId}:${result.data.change ?? 'unknown'}`} api={api} post={result.data} reload={result.refresh}/><FavoritedByPanel api={favoritedBy} post={result.data.ref}/></>}</div>
        <DeletionControls key={refId.instanceId+':'+refId.postId} controller={deletion} target={{ref:result.data.ref,asset:result.data.asset}}/>
        {analysisStarted&&analysis&&!concealed&&<div hidden={tab!=='analysis'}><ErrorBoundary><Suspense fallback={<Loading/>}>{analysis}</Suspense></ErrorBoundary></div>}
      </section>
    </div></div>}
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
export function PoolDetailPage({api,id,initialSize='medium',ratingDisplay,onRatingDisplayChange,deletion=null}:{api:LibraryAPI;id:string;initialSize?:GallerySize;deletion?:DeletionController|null} & ContentRatingDisplayProps) {
  const [page,setPage]=useState(1);
  const [size,setSize]=useState<GallerySize>(initialSize);
  const result=useRequest(useCallback((signal:AbortSignal)=>api.getPool(id,{limit:40,cursor:String(page)},{signal}),[api,id,page]));
  const viewer=useImageViewer();
  const deleted=useDeletionRecords(deletion);
  const visibility=useCallback((entry:ViewerEntry)=>deletionVisibility(deleted,entry.post,entry.assetId),[deleted]);
  const visiblePosts=result.phase==='success'?result.data.posts.items.filter(post=>post.status!=='deleted'&&deletionVisibility(deleted,post.ref,post.asset?.assetId)!=='deleted'):[];
  const source:ViewerCollection|null=result.phase==='success'?{
    label:'Pool · '+id,items:visiblePosts.map(post=>postViewerEntry(api,post)),previous:page>1?String(page-1):null,next:result.data.posts.nextCursor,
    loadPage:async(cursor,signal)=>{const next=await api.getPool(id,{limit:40,cursor},{signal});return {items:next.posts.items.map(post=>postViewerEntry(api,post)),previous:Number(cursor)>1?String(Number(cursor)-1):null,next:next.posts.nextCursor};}
  }:null;
  return <><Link href="/pools">返回圖片集</Link><PageHeader eyebrow="LIBRARY / POOL" title={result.data?.name??`Pool ${id}`} description={result.data?.description??'依 Pool 順序'} action={<GallerySizeControl size={size} onChange={setSize}/>}/>
    <ContentRatingControl ratingDisplay={ratingDisplay} onRatingDisplayChange={onRatingDisplayChange}/>
    {result.phase==='loading'?<Loading/>:result.phase==='error'?<OfflineState error={result.error} retry={result.refresh}/>:<><div className={`post-results grid gallery-${size}`}>{visiblePosts.map(post=><Link className="post-card" key={`${post.ref.instanceId}:${post.ref.postId}`} href={`/posts/${encodeURIComponent(post.ref.instanceId)}/${post.ref.postId}`} data-viewer-key={postViewerKey(post)} onClick={e=>{if(source)viewer.open(e,source,postViewerKey(post));}}>{deletionVisibility(deleted,post.ref,post.asset?.assetId)==='blocked'?<div className="post-placeholder"><p>刪除狀態待查證</p></div>:<PostPreview post={post} ratingDisplay={ratingDisplay}/>}<strong>#{post.ref.postId}</strong><ContentRatingBadge summary={post.nsfw}/><span className="muted inspector-gallery-tags">{galleryTagSummary(post.tags)}</span></Link>)}</div>{!visiblePosts.length&&<EmptyState/>}<div className="button-row"><button className="button" disabled={page===1} onClick={()=>setPage(p=>p-1)}>上一頁</button><span>第 {page} 頁</span><button className="button" disabled={!result.data.posts.nextCursor} onClick={()=>setPage(p=>p+1)}>下一頁</button></div></>}
    {viewer.session&&<FloatingImageViewer session={viewer.session} ratingDisplay={ratingDisplay} onClose={viewer.close} onDetail={viewer.openDetail} visibility={visibility} actions={image=><DeletionControls key={image.key} controller={deletion} target={image.post?{ref:image.post,asset:image.asset}:null}/>}/>}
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
