import { RecoveryPanel } from '../image-recovery/ui.ts';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent, PointerEvent, ReactNode } from 'react';
import { Link } from '../../shared/navigation.tsx';
import { safeError } from '../../core/errors.ts';
import { contentRatingLabel } from '../../core/content-rating.ts';
import { adjacentViewerEntry, extendViewerPage, viewerConcealed } from './index.ts';
import type { ViewerCollection, ViewerEntry, ViewerImage, ViewerPage, ViewerRatingMode } from './index.ts';
import { bindViewerKeyboard, createOpeningTransition } from './interaction.ts';
import './viewer.css';

export type ViewerSession = Readonly<{ source: ViewerCollection; key: string; origin: HTMLElement; bounds: DOMRect | null }>;
export function useImageViewer() {
  const [session, setSession] = useState<ViewerSession | null>(null);
  function open(event: MouseEvent<HTMLElement>, source: ViewerCollection, key: string) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !source.items.some(i=>i.key===key)) return;
    event.preventDefault();
    const origin = event.currentTarget;
    const image = origin.querySelector('img');
    const bounds = image?.complete && image.naturalWidth ? image.getBoundingClientRect() : null;
    setSession({source,key,origin,bounds});
  }
  return {session,open,close:()=>setSession(null)};
}

function ImageStage({image,concealed,takeOpeningOrigin,move}: {image:ViewerImage;concealed:boolean;takeOpeningOrigin:()=>DOMRect|null;move:(direction:-1|1)=>void}) {
  const [zoom,setZoom] = useState(1);
  const [pan,setPan] = useState({x:0,y:0});
  const [failed,setFailed] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{id:number;x:number;y:number;panX:number;panY:number}|null>(null);
  function changeZoom(value:number) {
    const next=Math.max(1,Math.min(4,value));
    setZoom(next); setPan({x:0,y:0});
  }
  function pointerDown(e:PointerEvent<HTMLDivElement>){
    if (concealed || !image.sample && !image.preview || drag.current || e.button!==0) return;
    drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,panX:pan.x,panY:pan.y};
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function pointerMove(e:PointerEvent<HTMLDivElement>){
    const start=drag.current;
    if (!start || start.id!==e.pointerId || zoom===1) return;
    const bounds=stage.current?.getBoundingClientRect(); if(!bounds)return;
    const x=(bounds.width*(zoom-1))/2,y=(bounds.height*(zoom-1))/2;
    setPan({x:Math.max(-x,Math.min(x,start.panX+e.clientX-start.x)),y:Math.max(-y,Math.min(y,start.panY+e.clientY-start.y))});
  }
  function pointerEnd(e:PointerEvent<HTMLDivElement>,canceled=false){
    const start=drag.current; if(!start||start.id!==e.pointerId)return;drag.current=null;
    const dx=e.clientX-start.x,dy=e.clientY-start.y;
    if(!canceled && e.pointerType==='touch' && zoom===1 && Math.abs(dx)>60 && Math.abs(dx)>Math.abs(dy)*1.5)move(dx<0?1:-1);
  }
  const path = image.sample ?? image.preview;
  return <div className="floating-image-stage">
    <div className={'floating-image-viewport'+(zoom>1?' is-zoomed':'')} ref={stage} onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerEnd} onPointerCancel={e=>pointerEnd(e,true)} onLostPointerCapture={()=>{drag.current=null;}}>
      {concealed?<p role="status" data-testid="viewer-concealed">已依分級偏好或目前圖片狀態遮蔽。</p>:!path||failed?<p role="status">目前無可讀取的授權圖片。</p>:
        <img src={path} alt={image.title} draggable={false} decoding="async" onError={()=>{takeOpeningOrigin();setFailed(true);}} style={{transform:'translate('+pan.x+'px,'+pan.y+'px) scale('+zoom+')'}} onLoad={e=>{
          const origin=takeOpeningOrigin();
          if(!origin||zoom!==1||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
          const target=e.currentTarget, dest=target.getBoundingClientRect();
          if(!dest.width||!dest.height||!origin.width||!origin.height||!target.animate)return;
          target.animate([{transformOrigin:'top left',transform:'translate('+(origin.left-dest.left)+'px,'+(origin.top-dest.top)+'px) scale('+(origin.width/dest.width)+','+(origin.height/dest.height)+')'},{transformOrigin:'top left',transform:'none'}],{duration:300,easing:'cubic-bezier(.2,.75,.25,1)'});
        }}/>}
    </div>
    <div className="button-row floating-image-zoom" aria-label="圖片縮放">
      <button type="button" className="button small-button" disabled={concealed||!path||failed||zoom===1} onClick={()=>changeZoom(zoom-.5)}>縮小</button>
      <span aria-live="polite">{Math.round(zoom*100)}%</span>
      <button type="button" className="button small-button" disabled={concealed||!path||failed||zoom===4} onClick={()=>changeZoom(zoom+.5)}>放大</button>
      <button type="button" className="button small-button" disabled={zoom===1} onClick={()=>changeZoom(1)}>重設</button>
    </div>
  </div>;
}

export function FloatingImageViewer({session, ratingDisplay, onClose, actions, visibility}: {
  session:ViewerSession; ratingDisplay:ViewerRatingMode; onClose:()=>void;
  actions?:(image:ViewerImage, remove:(predicate:(entry:ViewerEntry)=>boolean)=>void)=>ReactNode;
  visibility?:(entry:ViewerEntry)=>'visible'|'blocked'|'deleted';
}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const toolbar=useRef<HTMLElement>(null);
  const [opening]=useState(()=>createOpeningTransition(session.bounds));
  const [page,setPage]=useState<ViewerPage>(session.source);
  const [current,setCurrent]=useState(session.key);
  const [panel,setPanel]=useState(true);
  const [attempt,setAttempt]=useState(0);
  const [loaded,setLoaded]=useState<{key:string;attempt:number;image:ViewerImage|null;error:string|null}|null>(null);
  const [pageError,setPageError]=useState('');
  const [paging,setPaging]=useState(false);
  const request=useRef<AbortController|null>(null);
  const loadedPages=useRef(0);
  const entry=page.items.find(i=>i.key===current);
  const index=page.items.findIndex(i=>i.key===current);
  const readState=loaded?.key===current&&loaded.attempt===attempt?loaded:null;
  const image=readState?.image??null;
  const concealed=!!image&&(viewerConcealed(image,ratingDisplay)||!!entry&&(visibility?.(entry)==='blocked'||visibility?.(entry)==='deleted'));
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
    return ()=>{
      if(modal.open)modal.close();
      document.body.style.overflow=overflow;
      if(session.origin.isConnected)session.origin.focus({preventScroll:true});
      else document.querySelector<HTMLElement>('[data-viewer-key]')?.focus({preventScroll:true});
    };
  },[session]);
  useLayoutEffect(()=>{
    if(readState&&(!image||concealed||!(image.sample??image.preview)))opening.discard();
  },[readState,image,concealed,opening]);
  useEffect(()=>()=>{request.current?.abort();request.current=null;},[]);
  useEffect(()=>{
    if(!entry)return;
    const ctrl=new AbortController();
    let active=true;
    void entry.read(ctrl.signal).then(value=>{
      if(active&&!ctrl.signal.aborted)setLoaded({key:entry.key,attempt,image:value.key===entry.key?value:null,error:value.key===entry.key?null:'圖片識別已變更。'});
    },error=>{if(active&&!ctrl.signal.aborted)setLoaded({key:entry.key,attempt,image:null,error:safeError(error).message});});
    return ()=>{active=false;ctrl.abort();};
  },[entry,attempt]);
  // At most two adjacent authorized previews. Re-read authorization and
  // rating first; never preload originals, hidden media or unknown revisions.
  useEffect(()=>{
    if(!image || image.key!==current || concealed)return;
    const ctrl=new AbortController(), media:HTMLImageElement[]=[];
    const neighbors=[adjacentViewerEntry(page.items,current,-1),adjacentViewerEntry(page.items,current,1)];
    for(const neighbor of neighbors)if(neighbor&&(!visibility||visibility(neighbor)==='visible'))void neighbor.read(ctrl.signal).then(value=>{
      if(ctrl.signal.aborted||value.key!==neighbor.key||viewerConcealed(value,ratingDisplay)||!value.preview)return;
      const preload=new Image();media.push(preload);preload.src=value.preview;
    },()=>{});
    return ()=>{ctrl.abort();for(const preload of media)preload.removeAttribute('src');};
  },[page,current,image,concealed,ratingDisplay,visibility]);
  useEffect(()=>{
    if(!visibility||!page.items.some(item=>visibility(item)==='deleted'))return;
    if(entry&&visibility(entry)==='deleted')remove(item=>visibility(item)==='deleted');
    else setPage(old=>({...old,items:old.items.filter(item=>visibility(item)!=='deleted')}));
  },[visibility,page,entry]);
  async function move(direction:-1|1){
    if(request.current)return;
    const neighbor=adjacent(direction);setPageError('');
    if(neighbor){opening.discard();setCurrent(neighbor.key);setAttempt(0);setLoaded(null);return;}
    const cursor=boundary(direction),load=session.source.loadPage;
    if(!cursor||!load||loadedPages.current>=12)return;
    opening.discard();
    const ctrl=new AbortController();request.current=ctrl;setPaging(true);
    try{
      const next=await load(cursor,ctrl.signal);
      if(request.current!==ctrl||ctrl.signal.aborted)return;
      loadedPages.current++;
      const merged=extendViewerPage(page,{...next,items:next.items.filter(item=>visibility?.(item)!=='deleted')},direction);
      const candidate=adjacentViewerEntry(merged.items,current,direction);
      setPage(merged);
      if(candidate){setCurrent(candidate.key);setAttempt(0);setLoaded(null);}
      else setPageError('此頁沒有新的可見圖片；可繼續查閱下一個可用頁面。');
    }catch(e){if(request.current===ctrl&&!ctrl.signal.aborted)setPageError(safeError(e).message);}
    finally{if(request.current===ctrl){request.current=null;setPaging(false);}}
  }
  function remove(predicate:(item:ViewerEntry)=>boolean){
    opening.discard();
    request.current?.abort();request.current=null;setPaging(false);
    const remaining=page.items.filter(item=>!predicate(item));
    const next=page.items.slice(index+1).find(item=>!predicate(item))??page.items.slice(0,index).reverse().find(item=>!predicate(item));
    if(!next){onClose();return;}
    setPage({...page,items:remaining});setLoaded(null);setCurrent(next.key);setAttempt(0);
  }
  // Rebind after each commit so native key events always use the current page and entry.
  useLayoutEffect(()=>{
    if(!dialog.current||!toolbar.current)return;
    return bindViewerKeyboard(dialog.current,toolbar.current,direction=>void move(direction));
  });
  return <dialog ref={dialog} className="floating-image-viewer" aria-label="圖片瀏覽器" onCancel={e=>{if(e.target!==e.currentTarget)return;e.preventDefault();onClose();}}>
    <header ref={toolbar} tabIndex={-1} className="floating-image-toolbar">
      <div className="button-row"><button type="button" className="button small-button" disabled={paging||!canMove(-1)} onClick={()=>void move(-1)}>上一張</button><span aria-live="polite">{index+1} / {page.items.length}（已載入）</span><button type="button" className="button small-button" disabled={paging||!canMove(1)} onClick={()=>void move(1)}>下一張</button></div>
      <div className="button-row"><span className="muted small">{session.source.label}</span><button className="button small-button" type="button" aria-expanded={panel} onClick={()=>setPanel(v=>!v)}>{panel?'收合資訊':'展開資訊'}</button><button className="button small-button" type="button" onClick={onClose}>關閉</button></div>
    </header>
    {loadedPages.current>=12&&<p className="small muted">已達本次瀏覽的跨頁載入上限，請返回集合繼續瀏覽。</p>}{pageError&&<p role="alert">{pageError}</p>}{paging&&<p role="status">正在讀取相鄰頁面…</p>}
    <div className={'floating-image-layout'+(panel?'':' panel-collapsed')}>
      {image?<ImageStage key={current+':'+attempt} image={image} concealed={concealed} takeOpeningOrigin={opening.take} move={d=>void move(d)}/>:<div className="floating-image-viewport"><p role="status">{readState?.error??'正在確認圖片與版本…'}</p>{readState?.error&&<button className="button" onClick={()=>{opening.discard();setAttempt(v=>v+1);}}>重新讀取</button>}</div>}
      <aside className="floating-image-details" hidden={!panel} aria-label="圖片資訊">
        <h2>{image?.title??entry?.title??'圖片'}</h2>
        {entry&&<Link className="button" href={entry.href}>完整圖片資訊</Link>}
        {image&&<><p>{contentRatingLabel(image.rating)}</p><dl>{image.details.map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl><h3>正式標籤</h3><p>{image.tags.join(' · ')||'未取得'}</p><h3>AI 描述</h3><p>{image.caption??'未取得或尚未分析'}</p>{actions?.(image,remove)}{image.asset&&(!entry||visibility?.(entry)!=='blocked'&&visibility?.(entry)!=='deleted')&&<RecoveryPanel key={`${image.asset.assetId}:${image.asset.contentRevision}`} assetId={image.asset.assetId} revision={Number(image.asset.contentRevision)}/>}</>}
        {!image&&<div className="button-row"><button type="button" disabled>Soft Delete / 軟刪除</button><button type="button" disabled>Hard Delete / 永久刪除</button><p className="small muted">尚未確認圖片或刪除能力。</p></div>}
      </aside>
    </div>
  </dialog>;
}
