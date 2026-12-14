import { useLayoutEffect,useRef,type ReactNode } from 'react';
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
export function ImageDetail({media,summary,tab,onTab,children,availableTabs}:{media:ReactNode;summary:ReactNode;tab:ImageDetailTab;onTab:(tab:ImageDetailTab)=>void;children:ReactNode;availableTabs?:readonly ImageDetailTab[]}){
  const contentRef=useInspectorTabSlide(tab,tabOrder);
  const tabs=imageDetailTabs.filter(t=>!availableTabs||availableTabs.includes(t.id));
  const rootRef=useRef<HTMLDivElement>(null);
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
      const tabButton=target.closest<HTMLButtonElement>('.image-detail-tabs button[data-detail-tab]');
      if(!tabButton&&target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="combobox"],[role="slider"],[role="spinbutton"],[role="listbox"],[role="menu"],[role="tree"],[role="grid"],[role="tablist"]'))return;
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
  return <ImageAnnotationProvider mode={tab==='subjects'||tab==='related'?tab:null}><div ref={rootRef} className="image-workspace" data-testid="image-detail">
    <div className="image-detail-layout">
      <section className="panel image-media" aria-label="圖片">{media}</section>
      <section className="panel image-inspector inspector-stack">
        {summary}
        <nav className="inspector-tabs image-detail-tabs" aria-label="圖片資訊分頁">{tabs.map(t=><button type="button" key={t.id} data-detail-tab={t.id} aria-pressed={tab===t.id} onClick={()=>onTab(t.id)}>{t.label}</button>)}</nav>
        <div ref={contentRef} className="inspector-stack image-detail-content">{children}</div>
      </section>
    </div>
  </div></ImageAnnotationProvider>;
}

