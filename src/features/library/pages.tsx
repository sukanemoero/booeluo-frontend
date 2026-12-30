import { FavoritedByPanel } from './FavoritedByPanel.tsx';
import { NativeMediaLinkPanel } from './NativeMediaLinkPanel.tsx';
import { GalleryRevealProvider } from '../../shared/ui/gallery-reveal.tsx';
import { RelatedImageGallery } from './RelatedGallery.tsx';
import type { FavoritedByAPI } from './favorited-by.ts';
import { ProcessingIndicator,useProcessingSummary } from '../image-recovery/ui.ts';
import { Suspense, useCallback, useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link, useNavigate } from '../../shared/navigation.tsx';
import { useRequest,useRefreshingRequest } from '../../shared/use-request.ts';
import { t } from '../../shared/text.ts';
import { EmptyState, Loading, OfflineState, PageHeader } from '../../shared/ui/common.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import type { AssetRef,PostRef } from '../../core/contracts.ts';
import type { ContentRatingDisplayProps, LibraryAPI, PostSort, Tag } from './contract.ts';
import { postSorts, validateNativeTags } from './live.ts';
import { MetadataEditor } from './MetadataEditor.tsx';
import { ContentRatingBadge, ContentRatingControl, ConcealedMedia, PostPreview } from './ContentRating.tsx';
import { ContentRatingDetails } from '../../shared/ui/ContentRatingDetails.tsx';
import { concealContentRating } from './content-rating.ts';
import { safeError } from '../../core/errors.ts';
import { usePost, usePosts } from './hooks.ts';
import { postCursors } from './post-cursors.ts';
import { TagInspector } from './TagInspector.tsx';
import { galleryTagSummary } from './tag-presentation.ts';
import { ImageDetailImage } from '../../shared/ui/ImageAnnotation.tsx';
import { ImageDetail,ImageDetailPlaceholder,imageDetailTabs,type ImageDetailTab } from '../../shared/ui/ImageDetail.tsx';
import { CollapsibleSection,PropertyList } from '../../shared/ui/Information.tsx';
import { ErrorBoundary } from '../../shared/ui/ErrorBoundary.tsx';
import { FloatingImageViewer, useImageViewer, ViewerBackLink,useViewerRoute } from '../image-viewer/ui.ts';
import type { ReadAssetViewer,ViewerCollection, ViewerEntry } from '../image-viewer/index.ts';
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
  const [history, setHistory] = useState<readonly string[]>([]);
  const cursors = postCursors(history);
  const page = cursors.page;
  const result = usePosts(api, tags, sort, limit, favorites, cursors.current);
  const nextCursor = result.phase === 'success' ? result.data.nextCursor : null;
  const viewer=useImageViewer();
  const deleted=useDeletionRecords(deletion);
  const visibility=useCallback((entry:ViewerEntry)=>deletionVisibility(deleted,entry.post,entry.assetId),[deleted]);
  const visiblePosts=result.phase==='success'?result.data.items.filter(post=>post.status!=='deleted'&&deletionVisibility(deleted,post.ref,post.asset?.assetId)!=='deleted'):[];
  const source:ViewerCollection|null=result.phase==='success'?{
    label:'圖庫 · 第 '+page+' 頁',items:visiblePosts.map(post=>postViewerEntry(api,post)),
    previous:sort!=='random'?cursors.previous:null,next:sort!=='random'?nextCursor:null,
    ...(sort==='random'?{}:{loadPage:async(cursor:string,signal:AbortSignal)=>{
      const target = cursors.viewer(cursor);
      const next=await api.listPosts({tags,sort,limit,...(target.cursor?{cursor:target.cursor}:{}),...(favorites?{collection:'favorites' as const}:{})},{signal});
      return {items:next.items.map(post=>postViewerEntry(api,post)),previous:target.previous,next:next.nextCursor};
    }})
  }:null;
  function submit(event: FormEvent) { event.preventDefault(); try { const q=validateNativeTags(draft);setSearchError('');setHistory([]);navigate(`${favorites ? '/favorites' : '/posts'}${q ? `?tags=${encodeURIComponent(q)}` : ''}`); } catch(e){setSearchError(safeError(e).message);} }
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
      <select id="post-order" value={sort} onChange={(e) => { setHistory([]); const next=postSorts.find(v=>v===e.target.value);if(next)setSort(next); }}>
        <option value="newest">{t.newest}</option>
        <option value="oldest">{t.oldest}</option>
        {!api.corePosts && <><option value="score">高評分</option><option value="score_asc">低評分</option><option value="mpixels">高解析度</option><option value="mpixels_asc">低解析度</option><option value="landscape">橫向</option><option value="portrait">直向</option><option value="change">更新時間升冪</option><option value="change_desc">更新時間降冪</option><option value="random">隨機</option></>}
      </select>
      <div className="segmented">
        <button type="button" aria-pressed={view === 'grid'} aria-label={t.grid} onClick={() => setView('grid')}><Icon name="grid" /></button>
        <button type="button" aria-pressed={view === 'list'} aria-label={t.list} onClick={() => setView('list')}><Icon name="jobs" /></button>
      </div>
      {view==='grid'&&<GallerySizeControl size={size} onChange={setSize}/>}
      <ContentRatingControl ratingDisplay={ratingDisplay} onRatingDisplayChange={onRatingDisplayChange}/>
    </form>

    {searchError&&<p role="alert">{searchError}</p>}
    {suggestions.length>0&&<div className="button-row" aria-label="標籤建議">{suggestions.map(tag=><button key={tag.name} type="button" className="button small-button" onClick={()=>{const prefix=/^[-~]/.exec(term)?.[0]??'';setDraft(draft.slice(0,draft.length-term.length)+prefix+tag.name+' ');setSuggestions([]);}}>{tag.name} ({tag.postCount??'—'})</button>)}</div>}
    <p className="muted small">{api.corePosts ? 'Core 依圖片編號排序，最多六個標籤以部分文字比對。' : '支援原生標籤、-排除、萬用字元與合法 metatags；排序與分頁使用獨立控制。隨機排序不保證跨頁順序。'}</p>
    <div className="section-meta">
      <span>{tags ? `# ${tags}` : t.all}</span>
      <span>{result.phase === 'success' ? `${result.data.total ?? '—'} posts · 第 ${page} 頁` : '— posts'}</span>
    </div>
    <GalleryRevealProvider><div className="panel gallery-panel">{result.phase === 'loading' ? <Loading primary /> : result.phase === 'error' ? <OfflineState error={result.error} retry={result.refresh} /> : visiblePosts.length === 0 ? <EmptyState /> : <div className={`post-results ${view} gallery-${size}`} data-thumbnail-navigation="primary">{visiblePosts.map((post) => <Link className="post-card" data-thumbnail-target="" key={`${post.ref.instanceId}:${post.ref.postId}`} href={`/posts/${encodeURIComponent(post.ref.instanceId)}/${encodeURIComponent(post.ref.postId)}`} data-viewer-key={postViewerKey(post)} onClick={e=>{if(source)viewer.open(e,source,postViewerKey(post));}}>
      {deletionVisibility(deleted,post.ref,post.asset?.assetId)==='blocked'?<div className="post-placeholder thumbnail-frame"><p>刪除狀態待查證</p></div>:<PostPreview post={post} ratingDisplay={ratingDisplay} />}
      <strong>#
        {post.ref.postId}
      </strong>
      <ContentRatingBadge summary={post.nsfw} />
      <span className="muted inspector-gallery-tags">{view==='list'?post.tags.join(' ')||'—':galleryTagSummary(post.tags)}</span>
    </Link>)}</div>}</div></GalleryRevealProvider>

    {result.phase === 'success' && <div className="toolbar"><button className="button" disabled={page === 1} onClick={() => setHistory(history.slice(0, -1))}>上一頁</button><span>第 {page} 頁</span><button className="button" disabled={!nextCursor || history.includes(nextCursor) || page >= 1000} onClick={() => nextCursor && setHistory([...history, nextCursor])}>下一頁</button></div>}
    {viewer.session&&<FloatingImageViewer session={viewer.session} ratingDisplay={ratingDisplay} onClose={viewer.close} onDetail={viewer.openDetail} visibility={visibility} actions={image=><DeletionControls key={image.key} controller={deletion} target={image.post?{ref:image.post,asset:image.asset}:null}/>}/>}
    <footer className="page-footnote">
      <span>{t.privacy}</span>
      <span>資料以後端授權回應為準</span>
    </footer>
  </>;
}
/** Native metadata is editable only for the exact current linked Post. */
export function LinkedPostTags({api,refId,assetId,revision,deletion=null}:{api:LibraryAPI;refId:PostRef;assetId:string;revision:number;deletion?:DeletionController|null}){
  const result=usePost(api,refId),deleted=useDeletionRecords(deletion);
  if(result.phase==='loading')return <Loading/>;
  if(result.phase==='error')return <OfflineState error={result.error} retry={result.refresh}/>;
  const post=result.data;
  if(post.ref.instanceId!==refId.instanceId||post.ref.postId!==refId.postId||post.asset?.assetId!==assetId||post.asset.contentRevision!==String(revision)||post.status==='deleted'||deletionVisibility(deleted,refId,assetId)!=='visible')return <p className="muted">尚未確認目前原生圖片與資產版本的關聯，不能編輯標籤。</p>;
  return <><TagInspector tags={post.tags} types={post.tagTypes}/><MetadataEditor key={post.ref.postId+':'+(post.change??'unknown')} api={api} post={post} reload={result.refresh}/></>;
}
export function PostDetailPage({api,refId,analysis,hasLiveAnalysis=false,ratingDisplay,deletion=null,favoritedBy=null,readImage=null}:{
  api:LibraryAPI;refId:PostRef;
  analysis?:(tab:ImageDetailTab,asset:AssetRef|null)=>ReactNode;
  hasLiveAnalysis?:boolean;
  readImage?:ReadAssetViewer|null;
  deletion?:DeletionController|null;favoritedBy?:FavoritedByAPI|null;
} & Pick<ContentRatingDisplayProps,'ratingDisplay'>){
  const [selectedTab,setTab]=useState<ImageDetailTab>('overview');
  const [tagsVisited,setTagsVisited]=useState(false);
  const {instanceId,postId}=refId;
  const result=useRefreshingRequest(useCallback((signal:AbortSignal)=>api.getPost({instanceId,postId},{signal}),[api,instanceId,postId])),route=useViewerRoute();
  const deleted=useDeletionRecords(deletion);
  const deletionBlocked=deletionVisibility(deleted,refId,result.data?.asset?.assetId)!=='visible'||result.data?.status==='deleted';
  const concealed=deletionBlocked||result.phase==='success'&&concealContentRating(result.data.nsfw,ratingDisplay);
  const processing=useProcessingSummary(result.data?.asset?.assetId??null,result.data?.asset?Number(result.data.asset.contentRevision):null,result.phase==='success'&&!deletionBlocked&&route.active);
  const openProcessing=route.openDetail??undefined;
  const indicatorProps=openProcessing?{onOpen:openProcessing}:{};
  const post=result.phase==='success'?result.data:null;
  const fullAnalysis=!!post?.asset&&hasLiveAnalysis;
  const availableTabs=imageDetailTabs.filter(t=>(t.id!=='structure'&&t.id!=='subjects'&&t.id!=='mood'||fullAnalysis)&&(t.id!=='related'||!!post?.asset)).map(t=>t.id);
  const tab=availableTabs.includes(selectedTab)?selectedTab:'overview';
  return <>
    <div className="image-workspace-toolbar"><ViewerBackLink className="text-link back-link">{t.back}</ViewerBackLink><span className="workspace-refresh-status small muted" role="status">{result.checking?'更新中…':''}</span><button type="button" className="button small-button" disabled={result.checking} onClick={result.refresh}>重新讀取</button></div>
    {result.phase==='loading'?<ImageDetailPlaceholder/>:result.phase==='error'?<><PageHeader eyebrow="LIBRARY / POST" title={`#${refId.postId}`} description={refId.instanceId}/><OfflineState error={result.error} retry={result.refresh}/></>:post&&<ImageDetail key={refId.instanceId+':'+refId.postId+':'+(post.asset?.assetId??'native')+':'+(post.asset?.contentRevision??post.change??'unknown')} tab={tab} availableTabs={availableTabs} pending={processing.checking} checking={result.checking} identity={<div className="image-inspector-identity"><h1>#{refId.postId}</h1><span className="muted small">{refId.instanceId}</span></div>} onTab={next=>{setTab(next);if(next==='tags')setTagsVisited(true);}}
      media={<>
        {concealed?<ConcealedMedia/>:<ImageDetailImage src={post.media?.sample??post.media?.preview??post.media?.original??null} originalSrc={post.media?.original??null} previewSrc={post.media?.preview??null} alt={'#'+refId.postId} fallback={<><Icon name="image"/><p>沒有可讀取的授權圖片</p></>}/>}
      </>} summary={<><div className="inspector-heading"><ContentRatingBadge summary={post.nsfw}/><span className="muted small">{post.width??'—'} × {post.height??'—'}</span></div>{!deletionBlocked&&<ProcessingIndicator summary={processing} {...indicatorProps}/>}</>}>
      {tab==='overview'&&<>
        <section className="inspector-stack"><h3>基本資訊</h3><PropertyList items={[[t.dimensions,`${post.width??'—'} × ${post.height??'—'}`],[t.format,post.format??'—'],['Revision',post.asset?.contentRevision??'—'],[t.source,post.source??'—'],[`Booru ${t.rating}`,post.rating]]}/></section>
        {!concealed&&!result.checking&&post.ref.instanceId==='core'&&!post.asset&&api.getNativeMediaLink&&api.linkNativeMedia
          ? <NativeMediaLinkPanel key={post.ref.postId} api={api} refId={post.ref}/>
          : !fullAnalysis&&<p className="muted small">{post.asset?'目前未啟用完整圖片理解。':'尚未連結可執行的 AI 分析資產。'}</p>}
      </>}
      {tagsVisited&&<div className="inspector-stack" hidden={tab!=='tags'} inert={tab!=='tags'}><TagInspector tags={post.tags} types={post.tagTypes}/><ContentRatingDetails summary={post.nsfw}/>{!deletionBlocked&&<MetadataEditor key={post.ref.postId+':'+(post.change??'unknown')} api={api} post={post} reload={result.refresh}/>}</div>}
      {tab==='evidence'&&<section className="inspector-stack"><h3>圖片詳細資料</h3><PropertyList items={[[`Booru ${t.rating}`,post.rating],['AI Content Rating',<ContentRatingBadge summary={post.nsfw}/>],[t.dimensions,`${post.width??'—'} × ${post.height??'—'}`],[t.format,post.format??'—'],[t.source,post.source??'—'],['Post ID',post.ref.postId],['Instance',post.ref.instanceId],['Change',post.change??'—'],['Asset／版本',post.asset?<Link href={'/asset/'+post.asset.assetId+'?revision='+post.asset.contentRevision}>查看資產版本</Link>:'未連結']]}/></section>}
      {tab==='related'&&!deletionBlocked&&post.asset&&<><Link className="button small-button" href={'/search?asset='+post.asset.assetId+'&revision='+post.asset.contentRevision}>搜尋相似圖片</Link><RelatedImageGallery assetId={post.asset.assetId} revision={Number(post.asset.contentRevision)} readImage={readImage} ratingDisplay={ratingDisplay} deletion={deletion}/></>}
      {!concealed&&analysis&&<ErrorBoundary><Suspense fallback={<Loading/>}>{analysis(tab,post.asset)}</Suspense></ErrorBoundary>}
      {concealed&&(tab==='structure'||tab==='subjects'||tab==='mood'||tab==='evidence')&&<p className="muted">依內容分級偏好或圖片狀態遮蔽分析內容。</p>}
      {tab==='related'&&!post.asset&&<p className="muted">此圖片尚未連結 Processing 資產。</p>}
      <div hidden={tab!=='evidence'} inert={tab!=='evidence'} className="inspector-stack">{!deletionBlocked&&<FavoritedByPanel api={favoritedBy} post={post.ref}/>}<CollapsibleSection title="圖片管理"><DeletionControls key={refId.instanceId+':'+refId.postId} controller={deletion} target={{ref:post.ref,asset:post.asset}}/></CollapsibleSection></div>
    </ImageDetail>}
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
      {result.phase === 'loading' ? <Loading primary /> : result.phase === 'error' ? <OfflineState error={result.error} retry={result.refresh} /> : result.data.items.length === 0 ? <EmptyState icon="tag" /> : <ul className="data-list">{result.data.items.map((tag) => <li key={tag.name}>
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
    <div className="panel">{result.phase === 'loading' ? <Loading primary /> : result.phase === 'error' ? <OfflineState error={result.error} retry={result.refresh} /> : result.data.items.length === 0 ? <EmptyState icon="folder" /> : <ul className="data-list">{result.data.items.map((pool) => <li key={pool.id}>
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
  return <><Link href="/pools">返回圖片集</Link><PageHeader eyebrow="LIBRARY / POOL" title={result.data?.name??`Pool ${id}`} description={result.data?.description??'依 Pool 順序'} action={<div className="button-row"><GallerySizeControl size={size} onChange={setSize}/><ContentRatingControl ratingDisplay={ratingDisplay} onRatingDisplayChange={onRatingDisplayChange}/></div>}/>
    {result.phase==='loading'?<Loading primary/>:result.phase==='error'?<OfflineState error={result.error} retry={result.refresh}/> :<><GalleryRevealProvider><div className={`post-results grid gallery-${size}`} data-thumbnail-navigation="primary">{visiblePosts.map(post=><Link className="post-card" data-thumbnail-target="" key={`${post.ref.instanceId}:${post.ref.postId}`} href={`/posts/${encodeURIComponent(post.ref.instanceId)}/${post.ref.postId}`} data-viewer-key={postViewerKey(post)} onClick={e=>{if(source)viewer.open(e,source,postViewerKey(post));}}>{deletionVisibility(deleted,post.ref,post.asset?.assetId)==='blocked'?<div className="post-placeholder thumbnail-frame"><p>刪除狀態待查證</p></div>:<PostPreview post={post} ratingDisplay={ratingDisplay}/>}<strong>#{post.ref.postId}</strong><ContentRatingBadge summary={post.nsfw}/><span className="muted inspector-gallery-tags">{galleryTagSummary(post.tags)}</span></Link>)}</div></GalleryRevealProvider>{!visiblePosts.length&&<EmptyState/>}<div className="button-row"><button className="button" disabled={page===1} onClick={()=>setPage(p=>p-1)}>上一頁</button><span>第 {page} 頁</span><button className="button" disabled={!result.data.posts.nextCursor} onClick={()=>setPage(p=>p+1)}>下一頁</button></div></>}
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
    <div className="panel">{result.phase === 'loading' ? <Loading primary /> : result.phase === 'error' ? <OfflineState error={result.error} retry={result.refresh} /> : result.data.items.length === 0 ? <EmptyState icon="clock" /> : <ul className="data-list">{result.data.items.map((entry) => <li key={entry.id}>
      <span>{entry.jobId?<Link href={`/jobs/${entry.jobId}`}>{entry.jobId}</Link>:entry.id}<small>{entry.plan} · {entry.action}</small></span>
      <time dateTime={entry.createdAt}>{entry.createdAt}</time>
    </li>)}</ul>}</div>
    {result.phase==='success'&&<div className="button-row"><button className="button" disabled={!cursor} onClick={()=>setCursor(null)}>第一頁</button><button className="button" disabled={!result.data.nextCursor} onClick={()=>setCursor(result.data.nextCursor)}>下一頁</button></div>}
  </>;
}
