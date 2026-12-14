import { useLayoutEffect,useRef,useState,type PointerEvent,type ReactNode } from 'react';
import { useImageFocus,useImageViewScope,useWorkspaceFit,useRegisterWorkspaceFit } from './workspace-motion.ts';
import { useMotionAllowed } from './motion.ts';
import { motionTiming,motionEasing } from '../../core/motion.ts';
import { ImageZoomControls } from './ImageZoomControls.tsx';
import { useRevealPending } from './coordinated-reveal.tsx';
import { boundView,containSize,fitView,pixelZoom,zoomAt,detailZoomRange,clampZoom,zoomPercent,type MediaView,type Size } from '../../core/media-viewport.ts';

type Overlay=Readonly<{source:string;size:Size;render:(ready:boolean)=>ReactNode}>;
type Loaded=Readonly<{path:string;size:Size}>;
const emptySize:Size={width:0,height:0};
const sameSize=(a:Size,b:Size)=>a.width===b.width&&a.height===b.height;

/** Fixed viewport, one transform for the actual image rectangle and all overlays.
 * Sources must already have passed the caller's visibility/authorization checks.
 * Fit never requests the original merely to enlarge a sample. */
export function MediaViewport({src,originalSrc,alt,locked,overlay,annotationControls,fallback}:{
  src:string|null;originalSrc:string|null;alt:string;locked:boolean;
  overlay:Overlay|null;annotationControls:ReactNode;fallback:ReactNode;
}){
  const full=useImageFocus(),scope=useImageViewScope(),workspace=useWorkspaceFit();
  const animateViewport=useMotionAllowed('mediaViewport');
  const fitAnimation=useRef<Animation|null>(null);
  const frame=useRef<HTMLDivElement>(null),stage=useRef<HTMLDivElement>(null);
  const [viewport,setViewport]=useState<Size>(emptySize);
  const [view,setView]=useState<MediaView>(fitView);
  const [direct,setDirect]=useState(false);
  const [original,setOriginal]=useState(false),[actual,setActual]=useState(false);
  const [baseLoaded,setBaseLoaded]=useState<Loaded|null>(null),[alternateLoaded,setAlternateLoaded]=useState<Loaded|null>(null);
  const [baseFailed,setBaseFailed]=useState<string|null>(null),[alternateFailed,setAlternateFailed]=useState<string|null>(null);
  const [attempt,setAttempt]=useState(0);
  const drag=useRef<{id:number;x:number;y:number;view:MediaView}|null>(null);

  useLayoutEffect(()=>{
    const node=frame.current;
    if(!node)return;
    const measure=()=>{
      const next={width:node.clientWidth,height:node.clientHeight};
      setViewport(old=>sameSize(old,next)?old:next);
    };
    measure();
    const observer=new ResizeObserver(measure);observer.observe(node);
    return ()=>observer.disconnect();
  },[]);

  const requested=overlay?.source??(original?originalSrc:src)??src;
  const alternate=requested&&requested!==src?requested:null;
  const baseReady=!!src&&baseLoaded?.path===src&&baseFailed!==src;
  const alternateReady=!!alternate&&alternateLoaded?.path===alternate&&alternateFailed!==alternate;
  const requestedLoaded=alternate?alternateReady?alternateLoaded:null:baseReady?baseLoaded:null;
  const mismatch=!!overlay&&!!requestedLoaded&&requested===overlay.source&&!sameSize(requestedLoaded.size,overlay.size);
  const failed=alternate?alternateFailed:baseFailed;
  const ready=!!requestedLoaded&&!mismatch;
  useRevealPending(!!requested&&!ready&&failed!==requested&&!mismatch);
  // Keep the authorized base sample mounted while the same revision's alternate
  // source is decoded. Drop an alternate immediately when it is no longer
  // requested/authorized. Never project overlay geometry onto the fallback.
  useLayoutEffect(()=>{
    setAlternateLoaded(old=>old?.path===alternate?old:null);
    setAlternateFailed(old=>old===alternate?old:null);
  },[alternate]);
  useLayoutEffect(()=>{
    if(!mismatch||!requested)return;
    if(alternate)setAlternateFailed(requested);else setBaseFailed(requested);
  },[mismatch,requested,alternate]);
  const displayed=ready?requestedLoaded:baseReady&&!(mismatch&&requested===src)?baseLoaded:null;
  const path=displayed?.path??null;
  const activeOverlay=overlay&&ready&&path===overlay.source?overlay:null;
  const size=displayed?.size??null;
  const fitted=size?containSize(viewport,size):null;
  const range=detailZoomRange;
  const actualReady=!locked&&actual&&original&&ready&&path===originalSrc&&!!fitted&&!!size;
  const targetZoom=actualReady?pixelZoom(fitted!,size!):clampZoom(view.zoom,range);
  const effective=locked?fitView:fitted?boundView({...view,zoom:targetZoom},viewport,fitted):fitView;
  const available=!locked&&!!displayed&&!!fitted;
  const interactive=available&&!workspace?.busy;

  function stopDrag(){
    const id=drag.current?.id;drag.current=null;
    if(id!==undefined&&frame.current?.hasPointerCapture(id))frame.current.releasePointerCapture(id);
    setDirect(false);
  }
  function cancelFit(){const animation=fitAnimation.current;fitAnimation.current=null;animation?.cancel();}
  // Zoom/pan are temporary presentation state. Every tab, route, focus
  // mode or source identity change starts at Fit, including unlocked tabs.
  // Explicit original sizing is not restored; analysis can still request its
  // own verified overlay source through the existing authorization path.
  useLayoutEffect(()=>{
    cancelFit();stopDrag();setView(fitView);setOriginal(false);setActual(false);
  },[scope,full,locked,src,originalSrc]);
  useLayoutEffect(()=>{if(!animateViewport||!available){cancelFit();setDirect(false);}},[animateViewport,available]);
  useLayoutEffect(()=>()=>cancelFit(),[]);

  function visualView():MediaView{
    const box=stage.current?.getBoundingClientRect(),bounds=frame.current?.getBoundingClientRect();
    if(!box||!bounds||!fitted||box.width<=0)return effective;
    return boundView({zoom:box.width/fitted.width,x:box.left+box.width/2-bounds.left-bounds.width/2,y:box.top+box.height/2-bounds.top-bounds.height/2},viewport,fitted);
  }
  /** Freeze the existing geometry until the rendered image reaches Fit.
   * Keep an authorized original in place until the layout phase; never ask
   * for another source merely to animate this reset. */
  function prepareFit(animate:boolean):Animation|null{
    const node=stage.current,from=visualView();
    cancelFit();stopDrag();setView(fitView);setActual(false);
    if(!available||!animate||!animateViewport||!node||typeof node.animate!=='function'||
      Math.abs(from.zoom-1)<.001&&Math.abs(from.x)<.5&&Math.abs(from.y)<.5){setDirect(true);return null;}
    // Disable the ordinary CSS transform transition while WAAPI owns the
    // reset, including when a normal zoom transition is already in flight.
    setDirect(true);
    const transform=(v:MediaView)=>'translate(-50%, -50%) translate('+v.x+'px, '+v.y+'px) scale('+v.zoom+')';
    const animation=node.animate([{transform:transform(from)},{transform:transform(fitView)}],{
      duration:motionTiming.mediaViewport.transform,delay:motionTiming.mediaViewport.delay,easing:motionEasing.viewport,fill:'backwards'});
    fitAnimation.current=animation;
    const done=()=>{if(fitAnimation.current===animation){fitAnimation.current=null;setDirect(false);}};
    animation.onfinish=done;animation.oncancel=done;
    return animation;
  }
  useRegisterWorkspaceFit(prepareFit);
  function fit(){
    if(locked||workspace?.isMoving())return;
    stopDrag();setView(fitView);setOriginal(false);setActual(false);
  }
  function originalPixels(){
    if(locked||!originalSrc||workspace?.isMoving())return;
    stopDrag();setView(fitView);setOriginal(true);setActual(true);
    if(failed===originalSrc){if(originalSrc===src){setBaseFailed(null);setBaseLoaded(null);}else{setAlternateFailed(null);setAlternateLoaded(null);}setAttempt(n=>n+1);}
  }
  function changeZoom(value:number,immediate=false,anchor={x:0,y:0}){
    if(!interactive||!fitted||workspace?.isMoving())return;
    const next=clampZoom(value,range);
    const from=visualView();
    stopDrag();setActual(false);setDirect(immediate);setView(zoomAt(from,next,anchor,viewport,fitted));
  }
  // React's delegated wheel listener can be passive. A native scoped listener
  // prevents page scrolling only when this viewport actually consumes zoom.
  useLayoutEffect(()=>{
    const node=frame.current;
    if(!node||!available||!fitted)return;
    const wheel=(event:WheelEvent)=>{
      event.preventDefault();
      if(workspace?.isMoving())return;
      const bounds=node.getBoundingClientRect();
      const delta=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?viewport.height:1);
      const factor=Math.exp(-Math.max(-200,Math.min(200,delta))*.003);
      changeZoom(visualView().zoom*factor,true,{x:event.clientX-bounds.left-bounds.width/2,y:event.clientY-bounds.top-bounds.height/2});
    };
    node.addEventListener('wheel',wheel,{passive:false});
    return ()=>node.removeEventListener('wheel',wheel);
  });
  function pointerDown(event:PointerEvent<HTMLDivElement>){
    if(!interactive||!fitted||workspace?.isMoving()||event.button!==0||drag.current)return;
    const current=visualView();
    if(fitted.width*current.zoom<=viewport.width&&fitted.height*current.zoom<=viewport.height)return;
    drag.current={id:event.pointerId,x:event.clientX,y:event.clientY,view:current};
    if(!actualReady||Math.abs(current.zoom-effective.zoom)>.001)setActual(false);
    setView(current);setDirect(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function pointerMove(event:PointerEvent<HTMLDivElement>){
    const start=drag.current;
    if(!interactive||!fitted||workspace?.isMoving()||!start||start.id!==event.pointerId)return;
    setView(boundView({...start.view,x:start.view.x+event.clientX-start.x,y:start.view.y+event.clientY-start.y},viewport,fitted));
  }
  function pointerEnd(event:PointerEvent<HTMLDivElement>){
    if(drag.current?.id===event.pointerId)stopDrag();
  }

  function media(path:string,base:boolean){
    const isDisplayed=displayed?.path===path;
    const setLoaded=base?setBaseLoaded:setAlternateLoaded;
    const setFailed=base?setBaseFailed:setAlternateFailed;
    return <img key={(base?'base:':'alternate:')+path+(base&&baseFailed!==path?'':':'+attempt)} src={path} alt={isDisplayed?alt:''} draggable={false} decoding="async" referrerPolicy="no-referrer"
      className={'media-viewport-image'+(isDisplayed&&activeOverlay?' annotation-original':'')} data-ready={isDisplayed} aria-hidden={!isDisplayed}
      onLoad={event=>{
        const node=event.currentTarget;
        const commit=()=>{
          if(!node.isConnected)return;
          const image={width:node.naturalWidth,height:node.naturalHeight};
          if(!image.width||!image.height||overlay&&path===overlay.source&&!sameSize(image,overlay.size)){setFailed(path);return;}
          setLoaded({path,size:image});
        };
        // The actual mounted image is decoded before swapping visible layers;
        // there is no second request or artificial blank/fade interval.
        if(typeof node.decode==='function')void node.decode().then(commit,commit);else commit();
      }}
      onError={()=>setFailed(path)}/>;
  }
  return <div className="media-viewport" data-locked={locked}>
    <div ref={frame} className="media-viewport-frame" data-testid="media-viewport" data-locked={locked}
      data-zoom={effective.zoom} data-pannable={interactive&&!!fitted&&(fitted.width*effective.zoom>viewport.width+.5||fitted.height*effective.zoom>viewport.height+.5)}
      data-direct={direct&&!locked} aria-label={locked?'圖片（僅可點選區域）':'圖片（滾輪縮放，放大後拖曳）'}
      onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerEnd} onPointerCancel={pointerEnd} onLostPointerCapture={pointerEnd}
      onDoubleClick={event=>{
        if(!interactive)return;
        if(Math.abs(effective.zoom-1)>.001||actualReady)fit();
        else{const bounds=event.currentTarget.getBoundingClientRect();changeZoom(2,false,{x:event.clientX-bounds.left-bounds.width/2,y:event.clientY-bounds.top-bounds.height/2});}
      }}>
      <div ref={stage} className={'media-viewport-stage'+(activeOverlay?' annotation-stage':'')}
        style={{width:fitted?.width??viewport.width,height:fitted?.height??viewport.height,transform:'translate(-50%, -50%) translate('+effective.x+'px, '+effective.y+'px) scale('+effective.zoom+')'}}>
        {src&&baseFailed!==src&&media(src,true)}
        {alternate&&alternateFailed!==alternate&&media(alternate,false)}
        {activeOverlay?.render(true)}
      </div>
      {!displayed&&(!requested||failed===requested||mismatch)&&<div className="media-viewport-fallback">{fallback}</div>}
      {requested&&failed!==requested&&!ready&&!mismatch&&<span className={'media-viewport-loading small muted'+(displayed?' is-over-media':'')} role="status">{displayed?'正在載入另一個授權圖片來源…':'圖片載入中…'}</span>}
    </div>
    <div className="media-viewport-controls" aria-label="圖片縮放">
      <ImageZoomControls label={actualReady?'1:1':Math.round(effective.zoom*100)+'%'} enabled={interactive}
        canDecrease={effective.zoom>range.min+.001} canIncrease={effective.zoom<range.max-.001}
        range={{min:range.min*100,max:range.max*100,value:zoomPercent(effective.zoom,range),onChange:value=>changeZoom(value/100,true)}}
        onDecrease={()=>changeZoom(effective.zoom/1.25)} onIncrease={()=>changeZoom(effective.zoom*1.25)} onFit={fit}/>
      <button type="button" className="button small-button" disabled={locked||!!workspace?.busy||!originalSrc} aria-pressed={actualReady} onClick={originalPixels}>原始大小 1:1</button>
      {originalSrc&&((locked||workspace?.busy)?<button type="button" className="button small-button" disabled>開啟原圖</button>:<a className="button small-button" href={originalSrc} target="_blank" rel="noreferrer">開啟原圖</a>)}
    </div>
    <div className="media-viewport-status" aria-live="polite">
      {locked?<>{annotationControls??<span className="small muted">分析模式：圖片固定適應視窗，僅可點選區域。</span>}</>:<span className="small muted">{failed===requested&&requested?'圖片讀取失敗；可重試原始大小或恢復適應視窗。':original&&actual&&!actualReady?'正在載入授權原圖…':'拖曳滑桿或使用滾輪縮放，放大後拖曳；點擊比例恢復適應視窗。'}</span>}
      {locked&&overlay&&failed===overlay.source&&<span className="small muted" role="status">原圖尺寸或讀取未確認，已停用標記。</span>}
    </div>
  </div>;
}
