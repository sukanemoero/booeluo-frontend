import {BatchSelection,Compare,FavoriteAction} from './LibraryTools.tsx';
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
import { postSorts, validateCoreTags, validateNativeTags } from './live.ts';
import { MetadataEditor } from './MetadataEditor.tsx';
import { ContentRatingBadge, ContentRatingControl, ConcealedMedia, PostPreview } from './ContentRating.tsx';
import { ContentRatingDetails } from '../../shared/ui/ContentRatingDetails.tsx';
import { concealContentRating, concealReason } from './content-rating.ts';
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
type Filters={match:''|'exact'|'contains';exclude:string};
export type GalleryPosition={sort:PostSort;view:'grid'|'list';size:GallerySize;rating:''|'s'|'q'|'e';history:readonly string[];anchor:string;filters:Filters};
const tagNames:Readonly<Record<string,string>>={'0':'一般','1':'作者','3':'作品','4':'角色','5':'中繼'};
export function PostsPage({ api, memory,features={},canWrite=false,renderBatch, limit, tags, favorites = false, canUpload, initialSize = 'medium', ratingDisplay, onRatingDisplayChange, deletion = null }: {
  api: LibraryAPI;
  limit: number;
  tags: string;
  favorites?: boolean;
  memory?:Map<string,GalleryPosition>;
  features?:Readonly<Record<string,boolean>>;
  canWrite?:boolean;
  renderBatch?:((ids:readonly string[])=>ReactNode)|undefined;
  canUpload: boolean;
  initialSize?: GallerySize;
  deletion?: DeletionController|null;
} & ContentRatingDisplayProps) {
  const navigate = useNavigate();
  const position=JSON.stringify([favorites,tags,limit]);
  const [previous]=useState(()=>memory?.get(position));
  const [anchor,setAnchor]=useState(previous?.anchor);
  const advanced=!!api.corePosts&&features.post_filters_v1===true;
  const [filters,setFilters]=useState<Filters>(previous?.filters??{match:'',exclude:''});
  const [excludeText,editExclude]=useState(filters.exclude);
  const {match,exclude}=filters;
  const [selection,select]=useState<string[]>([]);
  const [compare,showCompare]=useState(false);
  const [draft, setDraft] = useState(tags);
  const [sort, setSort] = useState<PostSort>(previous?.sort??'newest');
  const [searchError,setSearchError]=useState('');
  const [composing,setComposing]=useState(false);
  const [suggestions,setSuggestions]=useState<readonly Tag[]>([]);
  const term=draft.split(/\s+/).at(-1) ?? '';
  useEffect(()=>{
    setSuggestions([]); const prefix=term.replace(/^[-~]/,'');
    if(composing || favorites || !prefix || /[:*?]/.test(prefix) || new TextEncoder().encode(prefix).length>100) return;
    const ctrl=new AbortController();
    const timer=setTimeout(()=>{void api.listTags({search:prefix,limit:8},{signal:ctrl.signal}).then(r=>{if(!ctrl.signal.aborted)setSuggestions(r.items);},()=>{});},250);
    return ()=>{clearTimeout(timer);ctrl.abort();};
  },[api,term,favorites,composing]);
  const [view, setView] = useState<'grid' | 'list'>(previous?.view??'grid');
  const [size,setSize]=useState<GallerySize>(previous?.size??initialSize);
  const [nativeRating, setNativeRating] = useState<'' | 's' | 'q' | 'e'>(previous?.rating??'');
  const [history, setHistory] = useState<readonly string[]>(previous?.history??[]);
  const cursors = postCursors(history);
  const page = cursors.page;
  const result = usePosts(api, tags, sort, limit, favorites, cursors.current, nativeRating || undefined,match||undefined,exclude||undefined);
  useEffect(()=>{select([]);showCompare(false);},[tags,sort,limit,favorites,cursors.current,nativeRating,match,exclude,ratingDisplay]);
  useEffect(()=>{
    if(result.phase!=='success'||!anchor)return;
    const el=Array.from(document.querySelectorAll<HTMLElement>('[data-viewer-key]')).find(e=>e.dataset.viewerKey===anchor);
    el?.focus({preventScroll:true});el?.scrollIntoView({block:'center'});setAnchor(undefined);
  },[result.phase,anchor]);
  const nextCursor = result.phase === 'success' ? result.data.nextCursor : null;
  const viewer=useImageViewer();
  const deleted=useDeletionRecords(deletion);
  const visibility=useCallback((entry:ViewerEntry)=>deletionVisibility(deleted,entry.post,entry.assetId),[deleted]);
  const visiblePosts=result.phase==='success'?result.data.items.filter(post=>post.status!=='deleted'&&deletionVisibility(deleted,post.ref,post.asset?.assetId)!=='deleted'):[];
  const canSelect=(post:typeof visiblePosts[number])=>post.ref.instanceId==='core'&&deletionVisibility(deleted,post.ref,post.asset?.assetId)==='visible'&&!concealContentRating(post.nsfw,ratingDisplay,post.rating);
  const selected=visiblePosts.filter(post=>canSelect(post)&&selection.includes(post.ref.postId)).map(post=>post.ref.postId);
  const source:ViewerCollection|null=result.phase==='success'?{
    label:`${favorites ? '我的收藏' : '圖庫'} · 第 ${page} 頁`,items:visiblePosts.map(post=>postViewerEntry(api,post)),
    previous:sort!=='random'?cursors.previous:null,next:sort!=='random'?nextCursor:null,
    ...(sort==='random'?{}:{loadPage:async(cursor:string,signal:AbortSignal)=>{
      const target = cursors.viewer(cursor);
      const next=await api.listPosts({tags,sort,limit,...(target.cursor?{cursor:target.cursor}:{}),...(favorites?{collection:'favorites' as const}:{}),...(nativeRating?{rating:nativeRating}:{}),...(match?{match}:{}),...(exclude?{exclude}:{})},{signal});
      return {items:next.items.map(post=>postViewerEntry(api,post)),previous:target.previous,next:next.nextCursor};
    }})
  }:null;
  function submit(event: FormEvent) { event.preventDefault(); if(composing)return; try { const q=api.corePosts?validateCoreTags(draft):validateNativeTags(draft);setSearchError('');setHistory([]);
    const nextPosition=JSON.stringify([favorites,q,limit]);
    if(q!==tags)memory?.set(nextPosition,{sort,view,size,rating:nativeRating,history:[],anchor:'',filters});
    navigate(`${favorites ? '/favorites' : '/posts'}${q ? `?tags=${encodeURIComponent(q)}` : ''}`); } catch(e){setSearchError(safeError(e).message);} }
  const coreTermCount = api.corePosts ? draft.trim().split(/\s+/u).filter(Boolean).length : 0;
  return <>
    <PageHeader eyebrow="LIBRARY" title={favorites ? t.favorites : t.posts} description={t.noDataHelp} action={canUpload ? <Link className="button primary" href="/upload">
      <Icon name="upload" />
      {t.addFiles}
    </Link> : null} />

    <form className="toolbar" onSubmit={submit}>
      <label className="search-field">
        <Icon name="search" />
        <span className="sr-only">{t.nativeSearch}</span>
        <input aria-label={t.nativeSearch}
          onCompositionStart={()=>setComposing(true)}
          onCompositionEnd={event=>{setDraft(event.currentTarget.value);setComposing(false);}}
          maxLength={api.corePosts ? 256 : 1024} placeholder={api.corePosts ? 'landscape sunset' : t.searchPlaceholder} value={draft} onChange={(e) => { setDraft(e.target.value); if (searchError) setSearchError(''); }} />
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
      {api.corePosts && <label className="content-rating-control" title="向伺服器篩選原圖分級（不會改變縮圖遮蔽偏好）。">
        <span className="sr-only">原圖分級篩選</span>
        <select aria-label="原圖分級篩選" value={nativeRating} onChange={e => { const v = e.target.value; if (v === '' || v === 's' || v === 'q' || v === 'e') { setNativeRating(v); setHistory([]); } }}>
          <option value="">原圖：全部</option>
          <option value="s">原圖：S（一般）</option>
          <option value="q">原圖：Q（疑似成人）</option>
          <option value="e">原圖：E（成人）</option>
        </select>
      </label>}
      <ContentRatingControl ratingDisplay={ratingDisplay} onRatingDisplayChange={onRatingDisplayChange}/>
    </form>

    {advanced&&<div className="toolbar ux-filters">
      <label>比對方式 <select value={match||'contains'} onChange={e=>{setHistory([]);setFilters({...filters,match:e.target.value==='exact'?'exact':'contains'});}}>
        <option value="contains">包含文字</option><option value="exact">精準標籤</option></select></label>
      <label>排除標籤 <input maxLength={256} value={excludeText} onChange={e=>editExclude(e.target.value)} placeholder="dog"/></label>
      <button type="button" className="button" onClick={()=>{try{const next=validateCoreTags(excludeText);setFilters({match:match||'contains',exclude:next});setHistory([]);setSearchError('');}catch(e){setSearchError(safeError(e).message);}}}>套用排除</button>
      {exclude&&<span>已排除 {exclude}</span>}
    </div>}
    {searchError&&<p role="alert">{searchError}</p>}
    {!composing&&suggestions.length>0&&<div className="button-row ux-suggestions" aria-label="標籤建議">{suggestions.map(tag=>{
      const isExcludeAttempt = Boolean(api.corePosts) && term.startsWith('-');
      if (isExcludeAttempt) {
        return advanced ? (
          <button key={tag.name} type="button" className="button small-button" onClick={()=>{
            const nextExclude = [exclude.trim(), tag.name].filter(Boolean).join(' ');
            setFilters({match: match || 'contains', exclude: nextExclude});
            editExclude(nextExclude);
            setDraft(draft.slice(0, draft.length - term.length).trimEnd());
            setHistory([]);
            setSuggestions([]);
          }}>排除 {tag.name} · {tagNames[tag.kind]??('類別 '+tag.kind)} ({tag.postCount??'—'})</button>
        ) : (
          <button key={tag.name} type="button" className="button small-button" onClick={()=>{
            setDraft(draft.slice(0, draft.length - term.length) + tag.name + ' ');
            setSuggestions([]);
            setSearchError('Core 查詢欄不支援 - 排除語法，已改以包含標籤帶入。');
          }}>{tag.name} · {tagNames[tag.kind]??('類別 '+tag.kind)} ({tag.postCount??'—'})</button>
        );
      }
      const prefix = api.corePosts ? '' : (/^[-~]/.exec(term)?.[0] ?? '');
      return <button key={tag.name} type="button" className="button small-button" onClick={()=>{
        setDraft(draft.slice(0,draft.length-term.length)+prefix+tag.name+' ');
        setSuggestions([]);
      }}>{tag.name} · {tagNames[tag.kind]??('類別 '+tag.kind)} {tag.aliases?.join(' / ')} ({tag.postCount??'—'})</button>;
    })}</div>}
    <p className="muted small">{api.corePosts ? `Core 依圖片編號排序，最多六個標籤，使用${match==='exact'?'精準比對':'部分文字比對'}（剩餘 ${Math.max(0, 6 - coreTermCount)} 個詞，${draft.trim().length}/256 字元）。` : '支援原生標籤、-排除、萬用字元與合法 metatags；排序與分頁使用獨立控制。隨機排序不保證跨頁順序。'}</p>
    <div className="section-meta">
      <span>{favorites ? '我的收藏' : '全部圖片'}{tags ? ` · # ${tags}` : ''}{nativeRating ? ` · 原圖 ${nativeRating.toUpperCase()}` : ''}</span>
      <span>{result.phase === 'success' ? (result.data.total != null ? `${result.data.total} posts · 第 ${page} 頁` : `本頁 ${visiblePosts.length} 張 · 第 ${page} 頁`) : '讀取中…'}</span>
    </div>
    <GalleryRevealProvider><div className="panel gallery-panel">{result.phase === 'loading' ? <Loading primary /> : result.phase === 'error' ? <OfflineState error={result.error} retry={result.refresh} /> : visiblePosts.length === 0 ? (
      result.data.items.length>0?<EmptyState title="本頁沒有可顯示的圖片" description="本頁項目已隱藏或刪除，請重新讀取或切換頁面。" action={<button className="button" onClick={result.refresh}>重新讀取</button>}/>:
      tags || nativeRating || exclude
        ? <EmptyState title="找不到符合條件的圖片" description="請試著清除原圖分級篩選或調整標籤條件。" action={<button type="button" className="button" onClick={() => {
          memory?.delete(position);
          memory?.delete(JSON.stringify([favorites, '', limit]));
          setSort('newest');
          setNativeRating('');
          setFilters({match:'',exclude:''});
          editExclude('');
          setDraft('');
          setHistory([]);
          setAnchor(undefined);
          navigate(favorites ? '/favorites' : '/posts');
        }}>清除篩選</button>} />
        : favorites
          ? <EmptyState title="我的收藏目前是空的" description="尚未收藏任何圖片，請先到全部圖片瀏覽。" action={<Link className="button primary" href="/posts">前往圖庫</Link>} />
          : <EmptyState title="尚未有圖片" description="可以先上傳第一張圖片到圖庫。" action={canUpload ? <Link className="button primary" href="/upload">前往上傳</Link> : undefined} />
    ) : <div className={`post-results ${view} gallery-${size}`} data-thumbnail-navigation="primary">{visiblePosts.map((post) => <div key={postViewerKey(post)} className="ux-tile"><Link className="post-card" data-thumbnail-target="" key={`${post.ref.instanceId}:${post.ref.postId}`} href={`/posts/${encodeURIComponent(post.ref.instanceId)}/${encodeURIComponent(post.ref.postId)}`} data-viewer-key={postViewerKey(post)} onClick={e=>{
        if(memory&&memory.size>=32)memory.delete(memory.keys().next().value??'');
        memory?.set(position,{sort,view,size,rating:nativeRating,history,anchor:postViewerKey(post),filters});
        if(source)viewer.open(e,source,postViewerKey(post));}}>
      {deletionVisibility(deleted,post.ref,post.asset?.assetId)==='blocked'?<div className="post-placeholder thumbnail-frame"><p>刪除狀態待查證</p></div>:<PostPreview post={post} ratingDisplay={ratingDisplay} />}
      <strong>#
        {post.ref.postId}
      </strong>
      <ContentRatingBadge summary={post.nsfw} />
      <span className="muted inspector-gallery-tags">{view==='list'?post.tags.join(' ')||'—':galleryTagSummary(post.tags)}</span>
    </Link>
    {api.corePosts&&canSelect(post)&&<div className="ux-actions">
      <label><input type="checkbox" aria-label={'選取 #'+post.ref.postId} checked={selected.includes(post.ref.postId)}
        disabled={selected.length>=100&&!selected.includes(post.ref.postId)}
        onChange={e=>{showCompare(false);select(e.target.checked?[...selected,post.ref.postId]:selected.filter(i=>i!==post.ref.postId));}}/>選取</label>
      {features.favorites_v1&&canWrite&&post.isFavorite!=null&&<FavoriteAction post={post} api={api} reload={result.refresh}/>}
      <Link href={'/search?post='+post.ref.postId}>以圖搜圖</Link>
    </div>}</div>)}</div>}</div></GalleryRevealProvider>
    {selected.length>0&&<section className="panel panel-body ux-selection" aria-label="已選圖片">
      <div className="toolbar"><strong>本頁已選 {selected.length} 張</strong>
      <button className="button" onClick={()=>{select([]);showCompare(false);}}>清除選取</button>
      {selected.length===2&&<button className="button primary" onClick={()=>showCompare(!compare)}>{compare?'收合比較':'比較兩張圖'}</button>}</div>
      {compare&&selected.length===2&&<Compare key={selected.join(',')} ids={selected} api={api} mode={ratingDisplay} close={()=>showCompare(false)}/>}
      {renderBatch&&<BatchSelection key={selected.join(',')} ids={selected} api={api} render={renderBatch}/>}
    </section>}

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
export function PostDetailPage({api,refId,canWrite=false,analysis,hasLiveAnalysis=false,ratingDisplay,deletion=null,favoritedBy=null,readImage=null}:{
  api:LibraryAPI;refId:PostRef;
  canWrite?:boolean;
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
  const concealed=deletionBlocked||result.phase==='success'&&concealContentRating(result.data.nsfw,ratingDisplay,result.data.rating);
  const concealedReason=deletionBlocked?'圖片已刪除或不可顯示':result.phase==='success'?concealReason(result.data.nsfw,result.data.rating):undefined;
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
        {concealed?<ConcealedMedia {...(concealedReason?{reason:concealedReason}:{})}/>:<ImageDetailImage src={post.media?.sample??post.media?.preview??post.media?.original??null} originalSrc={post.media?.original??null} previewSrc={post.media?.preview??null} alt={'#'+refId.postId} fallback={<><Icon name="image"/><p>沒有可讀取的授權圖片</p></>}/>}
      </>} summary={<><div className="inspector-heading"><ContentRatingBadge summary={post.nsfw}/><span className="muted small">{post.width??'—'} × {post.height??'—'}</span></div>{!deletionBlocked&&<ProcessingIndicator summary={processing} {...indicatorProps}/>}</>}>
      {tab==='overview'&&<>
        <section className="inspector-stack"><h3>基本資訊</h3><PropertyList items={[[t.dimensions,`${post.width??'—'} × ${post.height??'—'}`],[t.format,post.format??'—'],['Revision',post.asset?.contentRevision??'—'],[t.source,post.source??'—'],[`Booru ${t.rating}`,post.rating]]}/></section>
        {!concealed&&!result.checking&&post.ref.instanceId==='core'&&!post.asset&&api.getNativeMediaLink&&api.linkNativeMedia
          ? <NativeMediaLinkPanel canWrite={canWrite} post={post} reload={result.refresh} key={post.ref.postId} api={api} refId={post.ref}/>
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
  const result = useRequest(useCallback((signal: AbortSignal) => api.listTags({ limit, search: query, ...(api.corePosts ? {} : { order }) }, { signal }), [api, limit, query, order]));
  return <>
    <PageHeader eyebrow="LIBRARY / TAGS" title={t.tags} description={api.corePosts ? '依圖片使用張數遞減排序；同張數按名稱排序。' : t.advancedUnavailable} />
    <form className="toolbar" onSubmit={(event) => { event.preventDefault(); setQuery(draft); }}>
      <label className="search-field">
        <Icon name="search" />
        <span className="sr-only">{t.tags}</span>
        <input aria-label={t.tags} value={draft} maxLength={200} onChange={(event) => setDraft(event.target.value)} />
      </label>
      {api.corePosts
        ? <span className="muted small" aria-label="標籤排序">依使用張數排序</span>
        : <select aria-label="標籤排序" value={order} onChange={e=>{const v=e.target.value;if(v==='count'||v==='name'||v==='date')setOrder(v);}}><option value="count">數量</option><option value="name">名稱</option><option value="date">日期</option></select>}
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
    {result.phase==='success'&&<p className="muted small">目前顯示 {result.data.items.length} 個標籤。</p>}
  </>;
}
export function PoolsPage({ api, limit }: {
  api: LibraryAPI;
  limit: number;
}) {
  const [page,setPage]=useState(1);const [query,setQuery]=useState('');const [draft,setDraft]=useState('');
  const result = useRequest(useCallback((signal: AbortSignal) => api.listPools({ limit, cursor:String(page),search:query }, { signal }), [api, limit,page,query]));
  const isUnsupported = result.phase === 'error' && result.error.code === 'unsupported';
  return <>
    <PageHeader eyebrow="LIBRARY / POOLS" title={t.pools} description="依 Booru 原生 Pool 順序瀏覽。" />
    {!isUnsupported && <form className="toolbar" onSubmit={e=>{e.preventDefault();setPage(1);setQuery(draft);}}><input aria-label="Pool 搜尋" value={draft} maxLength={200} onChange={e=>setDraft(e.target.value)}/><button className="button">搜尋</button></form>}
    <div className="panel">{result.phase === 'loading' ? <Loading primary /> : isUnsupported ? <EmptyState icon="folder" title="這個圖庫尚未提供圖集" description="目前連線的資料來源未開放圖集查詢，請返回圖庫瀏覽圖片。" action={<Link className="button primary" href="/posts">返回圖庫</Link>} /> : result.phase === 'error' ? <OfflineState error={result.error} retry={result.refresh} /> : result.data.items.length === 0 ? <EmptyState icon="folder" title="目前沒有圖集" description={query ? '找不到符合條件的圖集，請試著清除搜尋條件。' : '這個圖庫目前尚未建立任何圖集。'} /> : <ul className="data-list">{result.data.items.map((pool) => <li key={pool.id}>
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
  return <><Link href="/pools">返回圖集</Link><PageHeader eyebrow="LIBRARY / POOL" title={result.data?.name??`Pool ${id}`} description={result.data?.description??'依圖集順序'} action={<div className="button-row"><GallerySizeControl size={size} onChange={setSize}/><ContentRatingControl ratingDisplay={ratingDisplay} onRatingDisplayChange={onRatingDisplayChange}/></div>}/>
    {result.phase==='loading'?<Loading primary/>:result.phase==='error'?<OfflineState error={result.error} retry={result.refresh}/> :<><GalleryRevealProvider><div className={`post-results grid gallery-${size}`} data-thumbnail-navigation="primary">{visiblePosts.map(post=><Link className="post-card" data-thumbnail-target="" key={`${post.ref.instanceId}:${post.ref.postId}`} href={`/posts/${encodeURIComponent(post.ref.instanceId)}/${post.ref.postId}`} data-viewer-key={postViewerKey(post)} onClick={e=>{if(source)viewer.open(e,source,postViewerKey(post));}}>{deletionVisibility(deleted,post.ref,post.asset?.assetId)==='blocked'?<div className="post-placeholder thumbnail-frame"><p>刪除狀態待查證</p></div>:<PostPreview post={post} ratingDisplay={ratingDisplay}/>}<strong>#{post.ref.postId}</strong><ContentRatingBadge summary={post.nsfw}/><span className="muted inspector-gallery-tags">{galleryTagSummary(post.tags)}</span></Link>)}</div></GalleryRevealProvider>{!visiblePosts.length&&<EmptyState/>}<div className="button-row"><button className="button" disabled={page===1} onClick={()=>setPage(p=>p-1)}>上一頁</button><span>第 {page} 頁</span><button className="button" disabled={!result.data.posts.nextCursor} onClick={()=>setPage(p=>p+1)}>下一頁</button></div></>}
    {viewer.session&&<FloatingImageViewer session={viewer.session} ratingDisplay={ratingDisplay} onClose={viewer.close} onDetail={viewer.openDetail} visibility={visibility} actions={image=><DeletionControls key={image.key} controller={deletion} target={image.post?{ref:image.post,asset:image.asset}:null}/>}/>}
  </>;
}
// Keep receipts visible while independently rechecking the current Post ACL.
// At most four reads at once. Never load media when checking a receipt.
function useReadableReceipts(api:LibraryAPI,entries:readonly import('./contract.ts').HistoryEntry[]|undefined){
  const [ids,publish]=useState<ReadonlySet<string>>(new Set());
  useEffect(()=>{
    const ctrl=new AbortController();
    const update=()=>{
      publish(new Set());
      const candidates=entries?.filter(e=>e.post&&e.post.instanceId==='core'&&e.action==='published').slice(0,50)??[];
      async function check(){
        while(candidates.length&&!ctrl.signal.aborted){
          const item=candidates.shift();
          if(!item?.post)continue;
          try{
            const post=await api.getPost(item.post,{signal:ctrl.signal});
            if(!ctrl.signal.aborted&&post.ref.postId===item.post.postId&&post.ref.instanceId==='core'&&post.status!=='deleted'){
              publish(old=>new Set([...old,item.id]));
            }
          }catch{/* Preserve the receipt without a link when access is unknown. */}
        }
      }
      const workers=Math.min(4,candidates.length);
      for(let i=0;i<workers;i++)void check();
    };
    if(entries&&api.corePosts)update();
    return ()=>ctrl.abort();
  },[api,entries]);
  return ids;
}
export function HistoryPage({ api, limit }: {
  api: LibraryAPI;
  limit: number;
}) {
  const [history,setHistory]=useState<readonly string[]>([]);
  const cursor=history.length?history[history.length-1]!:null;
  const page=history.length+1;
  const result = useRequest(useCallback((signal: AbortSignal) => api.listHistory({ limit,...(cursor?{cursor}:{}) }, { signal }), [api, limit,cursor]));
  const readable=useReadableReceipts(api,result.data?.items);
  return <>
    <PageHeader eyebrow="LIBRARY / HISTORY" title="上傳歷史" description="後端受理收據及任務狀態；並非完整 Booru 編輯歷史。" />
    <div className="panel">{result.phase === 'loading' ? <Loading primary /> : result.phase === 'error' ? <OfflineState error={result.error} retry={result.refresh} /> : result.data.items.length === 0 ? <EmptyState icon="clock" title="沒有上傳收據" description={cursor ? '這一頁沒有其他收據，請返回上一頁。' : '尚未有上傳紀錄，您可以前往上傳頁新增圖片。'} action={!cursor ? <Link className="button primary" href="/upload">前往上傳</Link> : undefined} /> : <ul className="data-list">{result.data.items.map((entry) => <li key={entry.id}>
      <span>{entry.post && (!api.corePosts||readable.has(entry.id)) ? <Link href={`/posts/${encodeURIComponent(entry.post.instanceId)}/${encodeURIComponent(entry.post.postId)}`}>開啟圖片 #{entry.post.postId}</Link> : entry.jobId ? <Link href={`/jobs/${entry.jobId}`}>{entry.jobId}</Link> : entry.id}<small>{entry.plan} · {entry.action}{entry.post&&api.corePosts&&!readable.has(entry.id)?' · 圖片存取待查證':entry.post ? ` · 收據 ${entry.id.slice(0, 8)}` : ''}</small></span>
      <time dateTime={entry.createdAt}>{Number.isFinite(Date.parse(entry.createdAt)) ? new Date(entry.createdAt).toLocaleString('zh-TW', { hour12: false }) : entry.createdAt}</time>
    </li>)}</ul>}</div>
    {result.phase==='success'&&<div className="button-row"><button className="button" disabled={page===1} onClick={()=>setHistory(h=>h.slice(0,-1))}>上一頁</button><button className="button" disabled={page===1} onClick={()=>setHistory([])}>第一頁</button><span>第 {page} 頁</span><button className="button" disabled={!result.data.nextCursor || history.includes(result.data.nextCursor)} onClick={()=>result.data.nextCursor&&setHistory(h=>[...h,result.data.nextCursor!])}>下一頁</button></div>}
  </>;
}
