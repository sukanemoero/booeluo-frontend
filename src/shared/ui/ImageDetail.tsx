import type { KeyboardEvent,ReactNode } from 'react';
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
  const onTabKey=(event:KeyboardEvent<HTMLElement>)=>{
    if(event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||!(event.target instanceof HTMLButtonElement))return;
    const next=adjacentInspectorTab(tabs.map(t=>t.id),event.target.dataset.detailTab??'',event.key);
    if(next===null)return;
    event.preventDefault();event.stopPropagation();
    if(next!==tab)onTab(next);
    event.currentTarget.querySelector<HTMLButtonElement>('button[data-detail-tab="'+next+'"]')?.focus({preventScroll:true});
  };
  return <ImageAnnotationProvider mode={tab==='subjects'||tab==='related'?tab:null}><div className="image-workspace" data-testid="image-detail">
    <div className="image-detail-layout">
      <section className="panel image-media" aria-label="圖片">{media}</section>
      <section className="panel image-inspector inspector-stack">
        {summary}
        <nav className="inspector-tabs image-detail-tabs" aria-label="圖片資訊分頁" onKeyDown={onTabKey}>{tabs.map(t=><button type="button" key={t.id} data-detail-tab={t.id} aria-pressed={tab===t.id} onClick={()=>onTab(t.id)}>{t.label}</button>)}</nav>
        <div ref={contentRef} className="inspector-stack image-detail-content">{children}</div>
      </section>
    </div>
  </div></ImageAnnotationProvider>;
}

