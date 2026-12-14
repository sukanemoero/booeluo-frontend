import { useState,type ReactNode } from 'react';
import './image-inspector.css';

export const imageDetailTabs=[{id:'overview',label:'概覽'},{id:'tags',label:'標籤'},{id:'understanding',label:'圖片理解'},{id:'related',label:'關聯'}] as const;
export type ImageDetailTab=typeof imageDetailTabs[number]['id'];

/** One layout and one tab strip, irrespective of the authorized Post/Asset read adapter. */
export function ImageDetail({media,summary,tab,onTab,children}:{media:ReactNode;summary:ReactNode;tab:ImageDetailTab;onTab:(tab:ImageDetailTab)=>void;children:ReactNode}){
  return <div className="image-workspace" data-testid="image-detail">
    <div className="image-detail-layout">
      <section className="panel image-media" aria-label="圖片">{media}</section>
      <section className="panel image-inspector inspector-stack">
        {summary}
        <nav className="inspector-tabs image-detail-tabs" aria-label="圖片資訊分頁">{imageDetailTabs.map(t=><button type="button" key={t.id} aria-pressed={tab===t.id} onClick={()=>onTab(t.id)}>{t.label}</button>)}</nav>
        <div className="inspector-stack image-detail-content">{children}</div>
      </section>
    </div>
  </div>;
}

/** Disclose without mounting expensive read-only content until opened. */
export function ImageDisclosure({title,children,defaultOpen=false}:{title:string;children:ReactNode;defaultOpen?:boolean}){
  const [opened,setOpened]=useState(defaultOpen);
  return <details className="image-detail-disclosure" open={opened} onToggle={e=>setOpened(e.currentTarget.open)}><summary>{title}</summary>{opened&&<div className="inspector-stack image-disclosure-body">{children}</div>}</details>;
}
