import { useLayoutEffect,useRef,useState,type ReactNode,type CSSProperties,type PointerEvent } from 'react';
import { Icon } from './Icon.tsx';
import { BrandedLoader,usePrimaryPageLoading } from './loading-motion.tsx';
import { ImageFocusContext,ImageViewScopeContext,WorkspaceMotionContext,useWorkspaceToggle } from './workspace-motion.ts';
import { useLocation } from '../navigation.tsx';
import { useAutoScrollbar } from './auto-scrollbar.ts';
import { RevealContext,useCoordinatedReveal,StableResize } from './coordinated-reveal.tsx';
import { adjacentInspectorTab } from '../../core/inspector-motion.ts';
import { useInspectorTabSlide } from './inspector-motion.ts';
import { ImageAnnotationProvider } from './ImageAnnotation.tsx';
import './image-inspector.css';

export const imageDetailTabs=[
  {id:'overview',label:'概覽'},
  {id:'structure',label:'結構'},
  {id:'subjects',label:'主體'},
  {id:'mood',label:'意境'},
  {id:'tags',label:'標籤'},
  {id:'related',label:'關聯'},
  {id:'evidence',label:'證據與詳細資料'},
] as const;
export type ImageDetailTab=typeof imageDetailTabs[number]['id'];
const tabOrder=imageDetailTabs.map(t=>t.id);

/** One layout and one tab strip, irrespective of the authorized Post/Asset read adapter. */
export function ImageDetail({media,summary,identity,tab,onTab,children,availableTabs,pending=false,checking=false}:{media:ReactNode;summary:ReactNode;identity?:ReactNode;pending?:boolean;checking?:boolean;tab:ImageDetailTab;onTab:(tab:ImageDetailTab)=>void;children:ReactNode;availableTabs?:readonly ImageDetailTab[]}){
  const location=useLocation();
  const contentRef=useInspectorTabSlide(tab,tabOrder);
  const reveal=useCoordinatedReveal(true,pending,tab);
  const [initialShown,setInitialShown]=useState(false);
  useLayoutEffect(()=>{if(reveal.revealed)setInitialShown(true);},[reveal.revealed]);
  const shown=initialShown||reveal.revealed;
  const tabs=imageDetailTabs.filter(t=>!availableTabs||availableTabs.includes(t.id));
  const rootRef=useRef<HTMLDivElement>(null);
  const layoutRef=useRef<HTMLDivElement>(null),scrollRef=useRef<HTMLDivElement>(null),toggleRef=useRef<HTMLButtonElement>(null);
  const workspace=useWorkspaceToggle(false,true,location+'\n'+tab);
  const {full,moving,busy,isMoving,toggle}=workspace;
  const [ratio,setRatio]=useState(60),[width,setWidth]=useState(0),[dragging,setDragging]=useState(false);
  const pointer=useRef<number|null>(null);
  const desktop=width>880;
  const left=Math.max(35,Math.min(75,ratio));
  const rightWidth=Math.max(280,Math.min(width-290,(width-10)*(100-left)/100));
  useAutoScrollbar(scrollRef);
  useLayoutEffect(()=>{
    const node=layoutRef.current;if(!node)return;
    const measure=()=>setWidth(node.clientWidth);
    measure();const observer=new ResizeObserver(measure);observer.observe(node);
    return()=>observer.disconnect();
  },[]);
  function resize(event:PointerEvent<HTMLDivElement>){
    if(pointer.current!==event.pointerId||!layoutRef.current)return;
    const rect=layoutRef.current.getBoundingClientRect();
    if(rect.width>0)setRatio(Math.max(35,Math.min(75,(event.clientX-rect.left)/rect.width*100)));
  }
  function endResize(event:PointerEvent<HTMLDivElement>){if(pointer.current===event.pointerId){pointer.current=null;setDragging(false);}}
  function toggleMode(){
    if(isMoving()||dragging)return;
    const focused=document.activeElement;
    if(focused&&((!full&&scrollRef.current?.closest('.image-inspector')?.contains(focused))||focused.closest('.media-zoom-group,.media-viewport-controls')))toggleRef.current?.focus({preventScroll:true});
    toggle();
  }
  // The active detail page owns plain Left/Right, even before a tab receives
  // focus. Native form controls, other widgets and open dialogs keep their keys.
  useLayoutEffect(()=>{
    const root=rootRef.current;
    if(!root)return;
    const doc=root.ownerDocument;
    const route=root.closest('.viewer-route-frame')??root;
    const main=root.closest('main');
    const onKey=(event:KeyboardEvent)=>{
      if(event.defaultPrevented||event.isComposing||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||
        root.closest('[hidden],[inert]')||doc.querySelector('dialog[open]'))return;
      const target=event.target;
      if(!(target instanceof Element))return;
      if(target!==doc.body&&target!==doc.documentElement&&target!==main&&!route.contains(target))return;
      // A focused related thumbnail owns its arrows; the active tab does not.
      if(target.closest('[data-thumbnail-target]'))return;
      const tabButton=target.closest<HTMLButtonElement>('.image-detail-tabs button[data-detail-tab]');
      if(!tabButton&&target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="combobox"],[role="slider"],[role="spinbutton"],[role="listbox"],[role="menu"],[role="tree"],[role="grid"],[role="tablist"],[role="separator"]'))return;
      if(event.key===' '||event.key==='Spacebar'){
        const control=target.closest('button,a[href],summary,[role="button"],[role="link"],[role="checkbox"],[role="radio"],[role="menuitem"]');
        // Space is the workstation shortcut on the neutral view and its
        // presentation controls; unrelated controls keep native activation.
        if(control&&!control.closest('.image-detail-tabs,.media-zoom-group,.image-focus-toggle'))return;
        event.preventDefault();
        if(!event.repeat)toggleMode();
        return;
      }
      if(full||isMoving())return;
      if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight'&&!(tabButton&&(event.key==='Home'||event.key==='End')))return;
      const next=adjacentInspectorTab(tabs.map(t=>t.id),tabButton?.dataset.detailTab??tab,event.key);
      if(next===null)return;
      event.preventDefault();
      if(next!==tab)onTab(next);
      // Only move focus within the tab strip when the user was already there.
      if(tabButton)root.querySelector<HTMLButtonElement>('button[data-detail-tab="'+next+'"]')?.focus({preventScroll:true});
    };
    doc.addEventListener('keydown',onKey);
    return ()=>doc.removeEventListener('keydown',onKey);
  });
  return <RevealContext.Provider value={reveal.report}><ImageViewScopeContext.Provider value={location}><ImageFocusContext.Provider value={full}><WorkspaceMotionContext.Provider value={workspace}><ImageAnnotationProvider mode={tab==='subjects'||tab==='related'?tab:null}><div ref={rootRef} className="image-workspace" data-testid="image-detail" aria-busy={checking||!shown} data-initial-reveal={shown} data-full-image={full} data-workspace-moving={moving} data-workspace-busy={busy} data-resizing={dragging}>
    <div ref={layoutRef} className="image-detail-layout" style={{'--image-inspector-width':desktop?rightWidth+'px':'40%'} as CSSProperties}>
      <section className="panel image-media" aria-label="圖片"><div className="image-media-body" inert={!shown}>{media}</div>
        {!shown&&<span className="workspace-reveal-status small muted" role="status">正在準備圖片資訊…</span>}
        <button ref={toggleRef} type="button" className="image-focus-toggle" aria-label={full?'顯示圖片資訊':'檢視全圖'} aria-keyshortcuts="Space" aria-pressed={full} aria-disabled={busy||undefined} onClick={toggleMode}><Icon name={full?'minimize':'maximize'}/></button>
      </section>
      <div className="image-splitter" role="separator" aria-label="調整圖片與資訊欄寬度" aria-orientation="vertical" aria-valuemin={35} aria-valuemax={75} aria-valuenow={Math.round(left)} tabIndex={desktop&&!full?0:-1} aria-hidden={!desktop||full} inert={!desktop||full}
        onPointerDown={event=>{if(event.button!==0||isMoving()||full)return;pointer.current=event.pointerId;event.currentTarget.setPointerCapture(event.pointerId);setDragging(true);resize(event);}}
        onPointerMove={resize} onPointerUp={endResize} onPointerCancel={endResize} onLostPointerCapture={endResize}
        onKeyDown={event=>{if(full||isMoving())return;const next=event.key==='ArrowLeft'?left-3:event.key==='ArrowRight'?left+3:event.key==='Home'?35:event.key==='End'?75:null;if(next!==null){event.preventDefault();setRatio(Math.max(35,Math.min(75,next)));}}}/>
      <div className="image-inspector-slot" inert={full} aria-hidden={full}>
        <section className="panel image-inspector inspector-stack">
          <header className="image-inspector-fixed" inert={!shown}>{identity}{summary}
            <nav className="inspector-tabs image-detail-tabs" aria-label="圖片資訊分頁">{tabs.map(t=><button type="button" key={t.id} data-detail-tab={t.id} aria-pressed={tab===t.id} aria-disabled={busy||undefined} onClick={()=>{if(!isMoving())onTab(t.id);}}>{t.label}</button>)}</nav>
          </header>
          <div ref={scrollRef} className="image-inspector-scroll auto-scrollbar" tabIndex={0} aria-label="圖片資訊內容">
            <div className="detail-reveal-region" data-revealed={reveal.revealed} inert={!reveal.revealed||checking} aria-hidden={!reveal.revealed}>
              <StableResize active={reveal.revealed&&!full&&!busy&&!dragging} scope={tab}><div ref={contentRef} className="inspector-stack image-detail-content">{children}</div></StableResize>
            </div>
          </div>
        </section>
      </div>
    </div>
  </div></ImageAnnotationProvider></WorkspaceMotionContext.Provider></ImageFocusContext.Provider></ImageViewScopeContext.Provider></RevealContext.Provider>;
}


/** The first server read reserves the workstation without inventing metadata. */
export function ImageDetailPlaceholder(){
  usePrimaryPageLoading();
  return <div className="image-annotation-root"><div className="image-workspace image-workspace-placeholder" data-testid="image-detail-placeholder" aria-busy="true">
    <div className="image-detail-layout">
      <section className="panel image-media"><div className="image-placeholder-message" role="status"><BrandedLoader variant="monogram"/><span>正在確認圖片資訊…</span></div></section>
      <div className="image-splitter" aria-hidden="true"/>
      <div className="image-inspector-slot"><section className="panel image-inspector"><div className="image-placeholder-lines" aria-hidden="true"><span/><span/><span/><span/><span/><span/></div></section></div>
    </div>
  </div></div>;
}
