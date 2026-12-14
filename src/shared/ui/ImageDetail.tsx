import type { ReactNode } from 'react';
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

/** One layout and one tab strip, irrespective of the authorized Post/Asset read adapter. */
export function ImageDetail({media,summary,tab,onTab,children,availableTabs}:{media:ReactNode;summary:ReactNode;tab:ImageDetailTab;onTab:(tab:ImageDetailTab)=>void;children:ReactNode;availableTabs?:readonly ImageDetailTab[]}){
  return <ImageAnnotationProvider mode={tab==='subjects'||tab==='related'?tab:null}><div className="image-workspace" data-testid="image-detail">
    <div className="image-detail-layout">
      <section className="panel image-media" aria-label="圖片">{media}</section>
      <section className="panel image-inspector inspector-stack">
        {summary}
        <nav className="inspector-tabs image-detail-tabs" aria-label="圖片資訊分頁">{imageDetailTabs.filter(t=>!availableTabs||availableTabs.includes(t.id)).map(t=><button type="button" key={t.id} aria-pressed={tab===t.id} onClick={()=>onTab(t.id)}>{t.label}</button>)}</nav>
        <div className="inspector-stack image-detail-content">{children}</div>
      </section>
    </div>
  </div></ImageAnnotationProvider>;
}

