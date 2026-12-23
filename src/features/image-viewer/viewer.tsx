import { ProcessingIndicator,useProcessingSummary } from '../image-recovery/ui.ts';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent, PointerEvent, ReactNode } from 'react';
import { Link, useNavigate } from '../../shared/navigation.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import { useViewerRoute } from './route-frame.tsx';
import { safeError } from '../../core/errors.ts';
import { contentRatingLabel } from '../../core/content-rating.ts';
import { boundView,clampZoom,containSize,fitView,fitAnchor,anchorMediaView,anchoredMediaView,viewerZoomRange,zoomAt,type AnchoredMediaView,type MediaGeometry,type MediaView,type Point } from '../../core/media-viewport.ts';
import { motionTiming,motionEasing } from '../../core/motion.ts';
import { adjacentViewerEntry, extendViewerPage, viewerConcealed, viewerMediaPaths } from './index.ts';
import type { ViewerCollection, ViewerEntry, ViewerImage, ViewerPage, ViewerRatingMode } from './index.ts';
import { bindViewerKeyboard, reducedViewerMotion, scheduleViewerSelection, viewerMotion } from './interaction.ts';
import { useMotionAllowed } from '../../shared/ui/motion.ts';
import { BrandedLoader,useLoadingPresence,useMinimumLoading } from '../../shared/ui/loading-motion.tsx';
import { useAutoScrollbar } from '../../shared/ui/auto-scrollbar.ts';
import { WorkspaceMotionContext,useWorkspaceToggle,useWorkspaceMotion } from '../../shared/ui/workspace-motion.ts';
import { ImageZoomControls } from '../../shared/ui/ImageZoomControls.tsx';
import { RevealContext,useCoordinatedReveal,StableResize } from '../../shared/ui/coordinated-reveal.tsx';
import './viewer.css';

export type ViewerSession = Readonly<{ source: ViewerCollection; key: string; origin: HTMLElement; panel?: boolean; loadedPages?: number }>;
export function useImageViewer() {
  const [session, setSession] = useState<ViewerSession | null>(null);
  const route = useViewerRoute();
  const navigate = useNavigate();
  function open(event: MouseEvent<HTMLElement>, source: ViewerCollection, key: string) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !source.items.some(i=>i.key===key)) return;
    event.preventDefault();
    const origin = event.currentTarget;
    setSession({source,key,origin});
  }
  function openDetail(href: string, restore: ViewerSession) {
    setSession(restore);
    (route.openDetail ?? navigate)(href);
  }
  return {session:route.active&&!route.presenting?session:null,open,close:()=>setSession(null),openDetail};
}

function ImageStage({image,concealed,active,move,onSettled}: {image:ViewerImage;concealed:boolean;active:boolean;move:(direction:-1|1)=>void;onSettled:(decoded:boolean)=>void}) {
  const [view,setView]=useState<AnchoredMediaView>(fitAnchor);
  const [measured,setMeasured]=useState<MediaGeometry|null>(null);
  const {zoom,x,y}=measured?anchoredMediaView(view,measured.viewport,measured.fitted):fitView;
  const imageNode=useRef<HTMLImageElement>(null);
  const fitAnimation=useRef<Animation|null>(null);
  const workspace=useWorkspaceMotion();
  const workspaceMoving=workspace?.isMoving;
  const viewerMotionAllowed=useMotionAllowed('viewer');
  const viewportMotionAllowed=useMotionAllowed('mediaViewport');
  const animateFitAllowed=viewerMotionAllowed&&viewportMotionAllowed;
  const [failures,setFailures]=useState<ReadonlySet<string>>(()=>new Set());
  const [decoded,setDecoded]=useState<ReadonlySet<string>>(()=>new Set());
  const settledMedia=useRef(false);
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{id:number;x:number;y:number;view:MediaView}|null>(null);
  const paths=viewerMediaPaths(image);
  const path=paths.find(source=>decoded.has(source)&&!failures.has(source))??null;
  const ready=!!path&&!concealed;
  const failed=paths.length>0&&paths.every(source=>failures.has(source));
  // A selected image may load its advertised original and one lightweight
  // fallback in parallel. Do not preload originals in adjacent collections.
  const fallback=[image.sample,image.preview].find(source=>!!source&&source!==image.original&&!failures.has(source));
  const sources=paths.filter(source=>!failures.has(source)&&(source===image.original||source===fallback||source===path)&&(!path||paths.indexOf(source)<=paths.indexOf(path)));
  const available=active&&ready;
  useLayoutEffect(()=>{
    if(concealed){setDecoded(new Set());setFailures(new Set());settledMedia.current=false;}
  },[concealed]);
  useLayoutEffect(()=>{
    if(concealed||settledMedia.current||(!ready&&!failed))return;
    settledMedia.current=true;onSettled(ready);
  },[ready,failed,concealed,onSettled]);
  const interactive=available&&!workspace?.busy;
  function stopDrag(){
    const id=drag.current?.id;drag.current=null;
    if(id!==undefined&&stage.current?.hasPointerCapture(id))stage.current.releasePointerCapture(id);
  }
  function cancelFit(){
    const animation=fitAnimation.current;
    fitAnimation.current=null;
    animation?.cancel();
  }
  /** During a visual reset the committed target is already Fit. Direct
   * manipulation must instead continue from the pixels currently on screen. */
  function renderedView():MediaView|null{
    const img=imageNode.current;if(!img)return null;
    const transform=getComputedStyle(img).transform;
    if(transform==='none')return fitView;
    try{
      const matrix=new DOMMatrixReadOnly(transform);
      const zoom=Math.hypot(matrix.a,matrix.b);
      return Number.isFinite(zoom)&&zoom>0&&Number.isFinite(matrix.e)&&Number.isFinite(matrix.f)
        ?{zoom,x:matrix.e,y:matrix.f}:null;
    }catch{return null;}
  }
  function interruptFit():MediaView|null{
    if(!fitAnimation.current)return null;
    const current=renderedView();
    cancelFit();
    return current;
  }
  function returnToFit(animate=true):Animation|null{
    stopDrag();
    const node=imageNode.current;
    if(fitAnimation.current&&animate&&animateFitAllowed&&available)return fitAnimation.current;
    const from=renderedView();
    cancelFit();
    setView(fitAnchor);
    if(!available||!animate||!animateFitAllowed||!node||!from||typeof node.animate!=='function'||
      Math.abs(from.zoom-1)<.001&&Math.abs(from.x)<.5&&Math.abs(from.y)<.5)return null;
    // The state is already committed. Backwards fill holds the starting
    // transform during the shared delay; after the animation the underlying
    // Fit transform takes over. No timer, input guard or queued action.
    const animation=node.animate([
      {transform:'translate('+from.x+'px,'+from.y+'px) scale('+from.zoom+')'},
      {transform:'translate(0px,0px) scale(1)'}
    ],{duration:motionTiming.mediaViewport.transform,delay:motionTiming.mediaViewport.delay,easing:motionEasing.viewport,fill:'backwards'});
    fitAnimation.current=animation;
    const done=()=>{if(fitAnimation.current===animation)fitAnimation.current=null;};
    animation.onfinish=done;animation.oncancel=done;
    return animation;
  }
  // Each layer is keyed by its own selection attempt. Never reset the
  // still-visible previous stage when the parent requests another image.
  // The incoming stage owns a fresh Fit state from its first render.
  useLayoutEffect(()=>{
    cancelFit();stopDrag();setView(fitAnchor);
  },[concealed]);
  // Quality upgrades keep the normalized image-space anchor and zoom.
  useLayoutEffect(()=>{cancelFit();stopDrag();},[path]);
  useLayoutEffect(()=>{
    if(!active){
      // Freeze an in-flight standalone Fit at its current pixels so the
      // outgoing layer does not snap to its target before crossfading.
      const current=interruptFit(),g=geometry();
      if(current&&g)setView(anchorMediaView(current,g.fitted));
      stopDrag();
    }
    if(!animateFitAllowed||concealed||failed)cancelFit();
  },[active,animateFitAllowed,concealed,failed]);
  useLayoutEffect(()=>{if(workspace?.busy)stopDrag();},[workspace?.busy]);
  useLayoutEffect(()=>()=>cancelFit(),[]);
  function geometry(){
    const node=stage.current,img=imageNode.current;
    if(!node||!img||!img.naturalWidth||!img.naturalHeight)return null;
    const css=getComputedStyle(node);
    const viewport={width:node.clientWidth,height:node.clientHeight};
    const content={
      width:viewport.width-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight),
      height:viewport.height-parseFloat(css.paddingTop)-parseFloat(css.paddingBottom)
    };
    const fitted=containSize(content,{width:img.naturalWidth,height:img.naturalHeight});
    return fitted?{viewport,fitted}:null;
  }
  function changeZoom(value:number,anchor:Point={x:0,y:0}){
    if(!interactive||workspace?.isMoving())return;
    const g=geometry();if(!g)return;
    const next=clampZoom(value,viewerZoomRange);
    if(next===1){returnToFit();return;}
    const interrupted=interruptFit();
    stopDrag();
    setView(old=>anchorMediaView(zoomAt(interrupted??anchoredMediaView(old,g.viewport,g.fitted),next,anchor,g.viewport,g.fitted),g.fitted));
  }
  useLayoutEffect(()=>{
    const node=stage.current;if(!node||!available)return;
    const wheel=(event:WheelEvent)=>{
      event.preventDefault();
      if(workspace?.isMoving())return;
      const delta=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?node.clientHeight:1);
      if(!delta)return;
      const g=geometry();if(!g)return;
      const bounds=node.getBoundingClientRect();
      const anchor={x:event.clientX-bounds.left-bounds.width/2,y:event.clientY-bounds.top-bounds.height/2};
      const factor=Math.exp(-Math.max(-200,Math.min(200,delta))*.003);
      const interrupted=interruptFit();
      stopDrag();
      setView(old=>{
        const current=interrupted??anchoredMediaView(old,g.viewport,g.fitted);
        const next=clampZoom(current.zoom*factor,viewerZoomRange);
        return next===1?fitAnchor:anchorMediaView(zoomAt(current,next,anchor,g.viewport,g.fitted),g.fitted);
      });
    };
    node.addEventListener('wheel',wheel,{passive:false});
    return()=>node.removeEventListener('wheel',wheel);
  },[available,workspaceMoving]);
  // Observe even pending/outgoing layers: the canonical image-space anchor
  // is projected into each new fitted rectangle, without accumulating clamps.
  useLayoutEffect(()=>{
    const node=stage.current;if(!node)return;
    const measure=()=>{
      const next=geometry();
      setMeasured(old=>!next?!old?old:null:old&&old.viewport.width===next.viewport.width&&old.viewport.height===next.viewport.height&&old.fitted.width===next.fitted.width&&old.fitted.height===next.fitted.height?old:next);
    };
    measure();const observer=new ResizeObserver(measure);observer.observe(node);
    return()=>observer.disconnect();
  },[path,ready,concealed]);
  function pointerDown(e:PointerEvent<HTMLDivElement>){
    if (!interactive || workspace?.isMoving() || drag.current || e.button!==0) return;
    const g=geometry();if(!g)return;
    const interrupted=interruptFit(),current=interrupted??anchoredMediaView(view,g.viewport,g.fitted);
    if(interrupted)setView(anchorMediaView(current,g.fitted));
    drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,view:current};
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function pointerMove(e:PointerEvent<HTMLDivElement>){
    const start=drag.current;
    if (!interactive || workspace?.isMoving() || !start || start.id!==e.pointerId || start.view.zoom<=1) return;
    const g=geometry();if(!g)return;
    setView(anchorMediaView(boundView({...start.view,x:start.view.x+e.clientX-start.x,y:start.view.y+e.clientY-start.y},g.viewport,g.fitted),g.fitted));
  }
  function pointerEnd(e:PointerEvent<HTMLDivElement>,canceled=false){
    const start=drag.current; if(!start||start.id!==e.pointerId)return;drag.current=null;
    const dx=e.clientX-start.x,dy=e.clientY-start.y;
    if(interactive && !workspace?.isMoving() && !canceled && e.pointerType==='touch' && start.view.zoom===1 && Math.abs(dx)>60 && Math.abs(dx)>Math.abs(dy)*1.5)move(dx<0?1:-1);
  }
  return <div className="floating-image-stage">
    <div className={'floating-image-viewport'+(zoom>1?' is-zoomed':'')} ref={stage} data-zoom={zoom} aria-label="圖片（滾輪縮放，放大後拖曳）" onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerEnd} onPointerCancel={e=>pointerEnd(e,true)} onLostPointerCapture={()=>{drag.current=null;}} onDoubleClick={event=>{
      const bounds=event.currentTarget.getBoundingClientRect();
      changeZoom(zoom===1?2:1,{x:event.clientX-bounds.left-bounds.width/2,y:event.clientY-bounds.top-bounds.height/2});
    }}>
      {concealed?<p role="status" data-testid="viewer-concealed">已依分級偏好或目前圖片狀態遮蔽。</p>:!paths.length||failed?<p role="status">目前無可讀取的授權圖片。</p>:sources.map(source=>{
        const displayed=ready&&source===path;
        const fail=()=>{setFailures(old=>new Set([...old,source]));setDecoded(old=>{const next=new Set(old);next.delete(source);return next;});};
        return <img key={source} ref={displayed?imageNode:undefined} src={source} alt={displayed?image.title:''} aria-hidden={!displayed} draggable={false} decoding="async" referrerPolicy="no-referrer" data-ready={displayed} data-source-quality={source===image.original?'original':source===image.sample?'sample':'preview'} onError={event=>{if(event.currentTarget.isConnected)fail();}} style={{transform:'translate('+x+'px,'+y+'px) scale('+zoom+')'}} onLoad={event=>{
          const node=event.currentTarget;
          const finish=()=>{
            if(!node.isConnected)return;
            if(!node.naturalWidth||!node.naturalHeight){fail();return;}
            setDecoded(old=>new Set([...old,source]));
          };
          if(typeof node.decode==='function')void node.decode().then(finish,()=>{if(node.isConnected)fail();});else finish();
        }}/>;
      })}
      {!concealed&&ready&&path!==image.original&&<span className="viewer-quality-status small" role="status">{image.original&&!failures.has(image.original)?'正在載入原圖…':path===image.preview?'目前顯示授權縮圖備援':'目前顯示授權樣本圖'}</span>}
    </div>
    <div className="button-row floating-image-zoom" aria-label="圖片縮放">
      <ImageZoomControls label={Math.round(zoom*100)+'%'} enabled={interactive} canDecrease={zoom>viewerZoomRange.min+.001} canIncrease={zoom<viewerZoomRange.max-.001}
        onDecrease={()=>changeZoom(zoom/1.25)} onIncrease={()=>changeZoom(zoom*1.25)} onFit={()=>changeZoom(1)}/>
    </div>
  </div>;
}

type ViewerReadState={key:string;attempt:number;image:ViewerImage|null;error:string|null};
type ToolbarSummary={attempt:number;summary:ReturnType<typeof useProcessingSummary>};
type ViewerActions=(image:ViewerImage,remove:(predicate:(entry:ViewerEntry)=>boolean)=>void)=>ReactNode;

function ViewerInformation({state,entry,pending,decoded,minimumPending,concealed,onReveal,onSummary,onOpen,onDetail,actions,remove}:{state:ViewerReadState;entry:ViewerEntry|undefined;pending:boolean;decoded:boolean;minimumPending:boolean;concealed:boolean;onReveal:()=>void;onSummary:(value:ToolbarSummary)=>void;onOpen:(href:string)=>void;onDetail:(href:string)=>void;actions:ViewerActions|undefined;remove:(predicate:(entry:ViewerEntry)=>boolean)=>void}){
  const image=state.image!;
  const processing=useProcessingSummary(image.asset?.assetId??null,image.asset?Number(image.asset.contentRevision):null,!concealed&&!!entry);
  const gate=useCoordinatedReveal(!pending||decoded,processing.checking,state.attempt);
  const fired=useRef(false);
  useLayoutEffect(()=>{if(pending&&decoded&&gate.revealed&&!minimumPending&&!fired.current){fired.current=true;onReveal();}},[pending,decoded,gate.revealed,minimumPending,onReveal]);
  useLayoutEffect(()=>{if(!pending&&!concealed&&entry)onSummary({attempt:state.attempt,summary:processing});},[pending,concealed,entry,state.attempt,processing,onSummary]);
  return <RevealContext.Provider value={gate.report}><div className="viewer-info-stage" data-info-pending={pending} inert={pending} aria-hidden={pending}>
    <div className="viewer-detail-heading"><span className="viewer-eyebrow">PICTURE DETAILS</span><h2>{image.title}</h2><span className="viewer-rating" data-rating={image.rating?.analysisState==='succeeded'?image.rating.rating:'unknown'}>{contentRatingLabel(image.rating)}</span>
      {entry?<Link className="button viewer-full-link" href={entry.href} onClick={event=>{if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();if(!pending)onDetail(entry.href);}}>完整圖片資訊<Icon name="arrow"/></Link>:<button className="button viewer-full-link" disabled>完整圖片資訊<Icon name="arrow"/></button>}
    </div>
    <section className="viewer-detail-section"><h3>基本資料</h3><dl className="viewer-properties">{image.details.map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value||'—'}</dd></div>)}</dl></section>
    <section className="viewer-detail-section viewer-tags-section"><h3>正式標籤 <span className="viewer-tag-count">{image.tags.length}</span></h3><StableResize active={!pending}>{image.tags.length?<ul className="viewer-tags">{image.tags.map((tag,i)=><li key={tag+':'+i}>{tag}</li>)}</ul>:<p className="viewer-muted">未取得</p>}</StableResize></section>
    <section className="viewer-detail-section viewer-caption-section"><h3>AI 描述</h3><StableResize active={!pending}><p className={image.caption?'viewer-caption':'viewer-muted'}>{image.caption??'未取得或尚未分析'}</p></StableResize></section>
    {actions&&<div className="viewer-detail-section viewer-management"><StableResize active={!pending}>{actions(image,remove)}</StableResize></div>}
    <div className="viewer-detail-section viewer-processing-section">{!concealed&&entry?<ProcessingIndicator summary={processing} onOpen={onOpen}/>:<span className="viewer-muted">目前未確認處理狀態。</span>}</div>
  </div></RevealContext.Provider>;
}
function ViewerInformationPlaceholder({title,loading,actions}:{title:string;loading:boolean;actions:boolean}){
  return <div className="viewer-info-placeholder"><div className="viewer-detail-heading"><span className="viewer-eyebrow">PICTURE DETAILS</span><h2>{title}</h2><span className="viewer-rating">{loading?'正在確認…':'尚未確認'}</span><button className="button viewer-full-link" disabled>完整圖片資訊<Icon name="arrow"/></button></div>
    <section className="viewer-detail-section"><h3>基本資料</h3><dl className="viewer-properties">{['Instance','尺寸','格式','Booru Rating','來源','日期'].map(name=><div key={name}><dt>{name}</dt><dd>—</dd></div>)}</dl></section>
    <section className="viewer-detail-section viewer-tags-section"><h3>正式標籤</h3><p className="viewer-muted">{loading?'正在讀取…':'未取得'}</p></section><section className="viewer-detail-section viewer-caption-section"><h3>AI 描述</h3><p className="viewer-muted">{loading?'正在讀取…':'未取得'}</p></section>
    {actions&&<section className="viewer-detail-section viewer-management"><h3>圖片管理</h3><div className="button-row"><button className="button" disabled>Soft Delete / 軟刪除</button><button className="button" disabled>Hard Delete / 永久刪除</button></div><p className="viewer-muted">尚未確認圖片或刪除能力。</p></section>}
    <div className="viewer-detail-section viewer-processing-section"><span className="viewer-muted">{loading?'正在確認處理狀態…':'處理狀態未確認'}</span></div>
  </div>;
}
export function FloatingImageViewer({session, ratingDisplay, onClose, onDetail, actions, visibility}: {
  session:ViewerSession; ratingDisplay:ViewerRatingMode; onClose:()=>void; onDetail:(href:string,restore:ViewerSession)=>void;
  actions?:(image:ViewerImage, remove:(predicate:(entry:ViewerEntry)=>boolean)=>void)=>ReactNode;
  visibility?:(entry:ViewerEntry)=>'visible'|'blocked'|'deleted';
}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const toolbar=useRef<HTMLElement>(null);
  const detailsRef=useRef<HTMLElement>(null);
  useAutoScrollbar(detailsRef);
  const [page,setPage]=useState<ViewerPage>(session.source);
  const [selection,setSelection]=useState({key:session.key,attempt:0});
  const requested=useRef(selection);
  const {key:current,attempt}=selection;
  const [settled,setSettled]=useState<typeof selection|null>(null);
  const [visible,setVisible]=useState(false);
  const [closing,setClosing]=useState(false);
  const closingRef=useRef(false);
  const closeTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const closeFinish=useRef<(()=>void)|null>(null);
  const animateViewer=useMotionAllowed('viewer');
  const animateLoading=useMotionAllowed('loading');
  const minimumPending=useMinimumLoading(attempt,animateViewer&&animateLoading&&!closing,motionTiming.viewer.minLoading);
  const panelMotion=useWorkspaceToggle(!(session.panel??true),animateViewer);
  const panel=!panelMotion.full,panelMoving=panelMotion.moving,panelBusy=panelMotion.busy;
  const layoutRef=useRef<HTMLDivElement>(null);
  const [layoutSize,setLayoutSize]=useState({width:0,height:0});
  useLayoutEffect(()=>{
    const node=layoutRef.current;if(!node)return;
    const measure=()=>{const width=node.clientWidth,height=node.clientHeight;setLayoutSize(old=>old.width===width&&old.height===height?old:{width,height});};
    measure();const observer=new ResizeObserver(measure);observer.observe(node);
    return()=>observer.disconnect();
  },[]);
  const layoutStyle=layoutSize.width&&layoutSize.height?{'--viewer-info-width':Math.max(290,Math.min(420,layoutSize.width*.28))+'px','--viewer-info-height':layoutSize.height*.4+'px'} as CSSProperties:undefined;
  const [loaded,setLoaded]=useState<ViewerReadState|null>(null);
  const [candidate,setCandidate]=useState<ViewerReadState|null>(null);
  const [decodedAttempt,setDecodedAttempt]=useState<number|null>(null);
  const [toolbarSummary,setToolbarSummary]=useState<ToolbarSummary|null>(null);
  const [outgoing,setOutgoing]=useState<ViewerReadState|null>(null);
  const [pageError,setPageError]=useState('');
  const [paging,setPaging]=useState(false);
  const request=useRef<AbortController|null>(null);
  const loadedPages=useRef(session.loadedPages??0);
  const entry=page.items.find(i=>i.key===current);
  const index=page.items.findIndex(i=>i.key===current);
  // Keep the last still-authorized display while the newest selection is
  // read and decoded. A pending selection is not a displayed image or an
  // operation target. A blocked/deleted/concealed source is removed at once.
  const displayedEntry=page.items.find(i=>i.key===loaded?.key);
  const readState=loaded;
  const image=readState?.image??null;
  const changing=!loaded||loaded.key!==current||loaded.attempt!==attempt;
  const isConcealed=(value:ViewerImage,item:ViewerEntry|undefined)=>viewerConcealed(value,ratingDisplay)||value.status==='deleted'||!item||visibility?.(item)==='blocked'||visibility?.(item)==='deleted';
  const concealed=!!image&&isConcealed(image,displayedEntry);
  // Failed/concealed media never waits for a decorative exit.
  const loaderPhase=useLoadingPresence(attempt,changing&&!closing,animateViewer&&animateLoading&&!closing&&(changing||!!image&&!concealed&&viewerMediaPaths(image).length>0),motionTiming.loading.fadeOut);
  const pendingCandidate=candidate&&candidate.key===current&&candidate.attempt===attempt?candidate:null;
  const candidateConcealed=!!pendingCandidate?.image&&isConcealed(pendingCandidate.image,entry);
  const candidateHasMedia=!!pendingCandidate?.image&&!candidateConcealed&&viewerMediaPaths(pendingCandidate.image).length>0;
  function finishCandidate(value:ViewerReadState,decoded=false){
    if(closingRef.current||requested.current.key!==value.key||requested.current.attempt!==value.attempt)return;
    // Fade the previous, still-authorized stage over the fully decoded new
    // stage. Never fade both images to the background or retain failed media.
    const crossfade=decoded&&animateViewer&&!panelMotion.isMoving()&&!!readState&&!!image&&viewerMediaPaths(image).length>0&&
      !concealed&&value.key!==readState.key&&!!value.image&&!isConcealed(value.image,entry);
    setOutgoing(crossfade?readState:null);
    setLoaded(value);setDecodedAttempt(null);
    setCandidate(old=>old&&old.key===value.key&&old.attempt===value.attempt?null:old);
  }
  const outgoingEntry=page.items.find(item=>item.key===outgoing?.key);
  const outgoingVisible=!!outgoing?.image&&!!image&&animateViewer&&!closing&&!changing&&!concealed&&
    !isConcealed(outgoing.image,outgoingEntry);
  useLayoutEffect(()=>{
    if(outgoing&&!outgoingVisible)setOutgoing(null);
  },[outgoing,outgoingVisible]);
  useEffect(()=>{
    if(!outgoing||!outgoingVisible)return;
    // animationend normally disposes the old layer. The bounded fallback
    // also covers canceled/skipped CSS events and hidden tabs.
    const timer=setTimeout(()=>setOutgoing(old=>old===outgoing?null:old),viewerMotion.delay+viewerMotion.fadeIn);
    return ()=>clearTimeout(timer);
  },[outgoing,outgoingVisible]);
  useLayoutEffect(()=>{
    if(pendingCandidate&&!candidateHasMedia)finishCandidate(pendingCandidate);
  },[pendingCandidate,candidateHasMedia]);
  useEffect(()=>{
    if(!pendingCandidate||!candidateHasMedia||decodedAttempt===pendingCandidate.attempt)return;
    // Network/decoder timeout, not an animation delay.
    const timer=setTimeout(()=>finishCandidate({...pendingCandidate,image:null,error:'圖片載入逾時，請重新讀取。'}),15000);
    return ()=>clearTimeout(timer);
  },[pendingCandidate,candidateHasMedia,decodedAttempt]);
  const showProcessing=!!image&&!concealed&&!changing&&!closing&&!!displayedEntry;
  const processing=toolbarSummary?.attempt===readState?.attempt?toolbarSummary?.summary:null;
  function openProcessing(href:string){
    if(!showProcessing||closingRef.current)return;
    const restore={...session,source:{...session.source,...page},key:current,panel,loadedPages:loadedPages.current};
    close(()=>onDetail(href,restore));
  }
  function togglePanel(){
    if(closingRef.current||request.current||!panelMotion.toggle())return;
    // Layout alone is guarded; preserve the current zoom and allow Enter.
    setOutgoing(null);toolbar.current?.focus({preventScroll:true});
  }
  function openInfo(href:string){
    if(changing||paging||closingRef.current||!image||!entry||href!==entry.href||requested.current.key!==current||requested.current.attempt!==attempt||visibility?.(entry)==='deleted'||image.status==='deleted')return;
    const restore={...session,source:{...session.source,...page},key:current,panel,loadedPages:loadedPages.current};
    close(()=>onDetail(href,restore));
  }
  function select(key:string) {
    panelMotion.cancel();
    const next={key,attempt:requested.current.attempt+1};
    requested.current=next;setOutgoing(null);setCandidate(null);setDecodedAttempt(null);setSelection(next);
  }
  function restoreOriginFocus(){
    if(session.origin.isConnected&&!session.origin.closest('[hidden],[inert]'))session.origin.focus({preventScroll:true});
    else Array.from(document.querySelectorAll<HTMLElement>('[data-viewer-key]')).find(el=>!el.closest('[hidden],[inert]'))?.focus({preventScroll:true});
  }
  function close(after=onClose) {
    if(closingRef.current)return;
    closingRef.current=true;panelMotion.cancel();setOutgoing(null);setClosing(true);setVisible(false);
    request.current?.abort();request.current=null;
    const finish=()=>{
      if(closeFinish.current!==finish)return;
      closeFinish.current=null;
      if(closeTimer.current!==null)clearTimeout(closeTimer.current);
      closeTimer.current=null;
      // Release the native modal's top-layer input lock before changing route.
      // Restore trigger focus before unmounting on dismiss so React's post-commit
      // selection restoration does not snap focus back to a prior landmark.
      const modal=dialog.current;
      if(modal?.open)modal.close();
      if(after===onClose)restoreOriginFocus();
      after();
    };
    closeFinish.current=finish;
    if(reducedViewerMotion()){finish();return;}
    closeTimer.current=setTimeout(finish,viewerMotion.close + viewerMotion.delay);
  }
  const adjacent=(direction:-1|1)=>adjacentViewerEntry(page.items,current,direction);
  const boundary=(direction:-1|1)=>direction===1?page.next:page.previous;
  const canMove=(direction:-1|1)=>!!adjacent(direction)||!!(session.source.loadPage&&boundary(direction)&&loadedPages.current<12);
  useLayoutEffect(()=>{
    const modal=dialog.current;
    if(!modal)return;
    const overflow=document.body.style.overflow;
    document.body.style.overflow='hidden';
    if(!modal.open)modal.showModal();
    toolbar.current?.focus({preventScroll:true});
    // Establish the transparent top-layer state before transitioning it.
    void getComputedStyle(modal).opacity;
    void getComputedStyle(modal,'::backdrop').opacity;
    if(reducedViewerMotion())setVisible(true);
    const frame=reducedViewerMotion()?null:requestAnimationFrame(()=>{if(!closingRef.current)setVisible(true);});
    return ()=>{
      if(frame!==null)cancelAnimationFrame(frame);
      if(closeTimer.current!==null)clearTimeout(closeTimer.current);
      closeTimer.current=null;closeFinish.current=null;
      if(modal.open)modal.close();
      document.body.style.overflow=overflow;
      if(session.origin.isConnected&&!session.origin.closest('[hidden],[inert]'))session.origin.focus({preventScroll:true});
      else Array.from(document.querySelectorAll<HTMLElement>('[data-viewer-key]')).find(el=>!el.closest('[hidden],[inert]'))?.focus({preventScroll:true});
    };
  },[session]);
  useEffect(()=>{
    if(closing)return;
    // The dwell coalesces requests even when visual motion is reduced.
    return scheduleViewerSelection(selection,setSettled);
  },[selection,closing]);
  useEffect(()=>{
    if(!animateViewer){
      if(closingRef.current)closeFinish.current?.();
      else setVisible(true);
    }
  },[animateViewer]);
  useEffect(()=>()=>{request.current?.abort();request.current=null;},[]);
  useEffect(()=>{
    if(closing||settled!==selection||!entry)return;
    const ctrl=new AbortController();
    let active=true;
    void entry.read(ctrl.signal).then(value=>{
      if(active&&!ctrl.signal.aborted&&requested.current===selection&&!closingRef.current)setCandidate({key:entry.key,attempt,image:value.key===entry.key?value:null,error:value.key===entry.key?null:'圖片識別已變更。'});
    },error=>{if(active&&!ctrl.signal.aborted&&requested.current===selection&&!closingRef.current)setCandidate({key:entry.key,attempt,image:null,error:safeError(error).message});});
    return ()=>{active=false;ctrl.abort();};
  },[entry,attempt,selection,settled,closing]);
  // At most two adjacent authorized previews. Re-read authorization and
  // rating first; never preload originals, hidden media or unknown revisions.
  useEffect(()=>{
    if(closing||changing||!image || image.key!==current || concealed)return;
    const ctrl=new AbortController(), media:HTMLImageElement[]=[];
    const neighbors=[adjacentViewerEntry(page.items,current,-1),adjacentViewerEntry(page.items,current,1)];
    for(const neighbor of neighbors)if(neighbor&&(!visibility||visibility(neighbor)==='visible'))void neighbor.read(ctrl.signal).then(value=>{
      if(ctrl.signal.aborted||value.key!==neighbor.key||viewerConcealed(value,ratingDisplay)||!value.preview)return;
      const preload=new Image();media.push(preload);preload.src=value.preview;
    },()=>{});
    return ()=>{ctrl.abort();for(const preload of media)preload.removeAttribute('src');};
  },[page,current,image,concealed,ratingDisplay,visibility,changing,closing]);
  useEffect(()=>{
    if(!visibility||!page.items.some(item=>visibility(item)==='deleted'))return;
    if(entry&&visibility(entry)==='deleted')remove(item=>visibility(item)==='deleted');
    else setPage(old=>({...old,items:old.items.filter(item=>visibility(item)!=='deleted')}));
  },[visibility,page,entry]);
  async function move(direction:-1|1){
    if(request.current||closingRef.current||panelMotion.isMoving())return;
    const from=requested.current.key;
    const neighbor=adjacentViewerEntry(page.items,from,direction);setPageError('');
    if(neighbor){select(neighbor.key);return;}
    const cursor=boundary(direction),load=session.source.loadPage;
    if(!cursor||!load||loadedPages.current>=12)return;
    const ctrl=new AbortController();request.current=ctrl;setPaging(true);
    try{
      const next=await load(cursor,ctrl.signal);
      if(request.current!==ctrl||ctrl.signal.aborted)return;
      loadedPages.current++;
      const merged=extendViewerPage(page,{...next,items:next.items.filter(item=>visibility?.(item)!=='deleted')},direction);
      const candidate=adjacentViewerEntry(merged.items,from,direction);
      setPage(merged);
      if(candidate)select(candidate.key);
      else setPageError('此頁沒有新的可見圖片；可繼續查閱下一個可用頁面。');
    }catch(e){if(request.current===ctrl&&!ctrl.signal.aborted)setPageError(safeError(e).message);}
    finally{if(request.current===ctrl){request.current=null;setPaging(false);}}
  }
  function remove(predicate:(item:ViewerEntry)=>boolean){
    request.current?.abort();request.current=null;setPaging(false);
    const remaining=page.items.filter(item=>!predicate(item));
    const next=page.items.slice(index+1).find(item=>!predicate(item))??page.items.slice(0,index).reverse().find(item=>!predicate(item));
    if(!next){setLoaded(null);close();return;}
    setPage({...page,items:remaining});setLoaded(null);select(next.key);
  }
  // Rebind after each commit so native key events always use the current page and entry.
  useLayoutEffect(()=>{
    if(closing||!dialog.current||!toolbar.current)return;
    return bindViewerKeyboard(dialog.current,toolbar.current,direction=>void move(direction),()=>{if(entry)openInfo(entry.href);},togglePanel);
  });
  const stages:{state:ViewerReadState;image:ViewerImage;pending:boolean;outgoing:boolean;concealed:boolean}[]=[];
  if(outgoingVisible&&outgoing?.image)stages.push({state:outgoing,image:outgoing.image,pending:false,outgoing:true,concealed:false});
  if(readState&&image)stages.push({state:readState,image,pending:false,outgoing:false,concealed});
  if(pendingCandidate?.image&&candidateHasMedia&&pendingCandidate.attempt!==readState?.attempt)stages.push({state:pendingCandidate,image:pendingCandidate.image,pending:true,outgoing:false,concealed:false});
  return <dialog ref={dialog} className="floating-image-viewer" data-visible={visible} data-closing={closing} aria-label="圖片瀏覽器" onCancel={e=>{if(e.target!==e.currentTarget)return;e.preventDefault();close();}}>
    <header ref={toolbar} tabIndex={-1} className="floating-image-toolbar" inert={closing}>
      <div className="viewer-navigation">
        <button type="button" className="button viewer-nav-button" aria-label="上一張" disabled={panelBusy||paging||!canMove(-1)} onClick={()=>void move(-1)}><Icon name="chevron" className="viewer-prev-icon"/><span>上一張</span></button>
        <div className="viewer-position"><strong aria-live="polite">{index+1} <span>/ {page.items.length}</span></strong><small>{changing?'讀取中':'已載入'}</small></div>
        <button type="button" className="button viewer-nav-button" aria-label="下一張" disabled={panelBusy||paging||!canMove(1)} onClick={()=>void move(1)}><span>下一張</span><Icon name="chevron"/></button>
      </div>
      <div className="viewer-toolbar-actions">
        <div className="viewer-source-group">
          {showProcessing&&processing?<ProcessingIndicator summary={processing} iconOnly onOpen={openProcessing}/>:<span className="viewer-processing-spacer" aria-hidden="true"/>}
          <span className="viewer-source muted small" title={session.source.label}>{session.source.label}</span>
        </div>
        <button className="button viewer-tool-button viewer-panel-toggle" type="button" aria-expanded={panel} aria-keyshortcuts="Space" aria-disabled={panelBusy||paging||undefined} onClick={togglePanel}>{panel?'收合資訊':'展開資訊'}</button>
        <button className="button viewer-tool-button" type="button" onClick={()=>close()}><Icon name="close"/>關閉</button>
      </div>
    </header>
    {(pageError||paging||loadedPages.current>=12)&&<div className="viewer-notice">{pageError&&<p role="alert">{pageError}</p>}{paging&&<p role="status">正在讀取相鄰頁面…</p>}{loadedPages.current>=12&&<p className="small muted">已達本次跨頁載入上限，請返回集合繼續瀏覽。</p>}</div>}
    <div ref={layoutRef} style={layoutStyle} className={'floating-image-layout'+(panel?'':' panel-collapsed')} data-panel-moving={panelMoving} data-panel-busy={panelBusy} data-changing={changing} aria-busy={changing} inert={closing||changing}>
      <WorkspaceMotionContext.Provider value={panelMotion}><div className="viewer-media-slot">
        {!image&&<div className="floating-image-viewport viewer-empty"><Icon name="image"/><p role="status">{changing?'正在確認圖片與版本…':readState?.error??'目前無可讀取的授權圖片。'}</p>{!changing&&readState?.error&&<button className="button" disabled={panelBusy} onClick={()=>{if(!panelMotion.isMoving())select(current);}}>重新讀取</button>}</div>}
        {stages.map(stage=><div key={stage.state.attempt} className="viewer-stage-layer" data-pending={stage.pending} data-outgoing={stage.outgoing} inert={stage.pending||stage.outgoing} aria-hidden={stage.pending||stage.outgoing}
          onAnimationEnd={event=>{if(stage.outgoing&&event.target===event.currentTarget&&event.animationName==='viewer-image-swap')setOutgoing(old=>old===stage.state?null:old);}}>
          <ImageStage image={stage.image} concealed={stage.concealed} active={!stage.pending&&!stage.outgoing&&!changing&&!closing} move={d=>void move(d)} onSettled={decoded=>{if(!stage.pending||requested.current.attempt!==stage.state.attempt||closingRef.current)return;if(decoded)setDecodedAttempt(stage.state.attempt);else finishCandidate({...stage.state,image:null,error:'目前無可讀取的授權圖片。'});}}/>
        </div>)}
        {loaderPhase!=='hidden'&&<div key={'loading:'+attempt} className="viewer-loading-overlay" data-loading-phase={loaderPhase}
          role={loaderPhase==='enter'?'status':undefined} aria-label={loaderPhase==='enter'?'正在讀取選取圖片':undefined} aria-hidden={loaderPhase==='exit'||undefined} inert={loaderPhase==='exit'}>
          <BrandedLoader variant="focus"/><span className="small">{changing&&image&&!concealed?'正在讀取下一張圖片…':'圖片載入中…'}</span>
        </div>}
        {changing&&image&&!concealed&&<span className="viewer-switch-status small" aria-hidden="true">正在讀取選取圖片；暫時顯示上一張。</span>}
      </div></WorkspaceMotionContext.Provider>
      <div className="viewer-info-clip" data-panel-visible={panel} data-panel-moving={panelMoving} inert={!panel} aria-hidden={!panel}>
      <aside ref={detailsRef} className="floating-image-details auto-scrollbar" data-panel-visible={panel} aria-label="圖片資訊">
        <div className="viewer-info-slot">
          {!image&&<ViewerInformationPlaceholder title={entry?.title??'圖片'} loading={changing} actions={!!actions}/>}
          {stages.filter(stage=>!stage.outgoing).map(stage=><ViewerInformation key={stage.state.attempt} state={stage.state} entry={stage.pending?entry:displayedEntry} pending={stage.pending} decoded={!stage.pending||decodedAttempt===stage.state.attempt} minimumPending={minimumPending} concealed={stage.concealed}
            onReveal={()=>finishCandidate(stage.state,true)} onSummary={setToolbarSummary} onOpen={openProcessing} onDetail={openInfo} actions={actions} remove={remove}/>)}
        </div>
      </aside>
      </div>
    </div>
  </dialog>;
}
