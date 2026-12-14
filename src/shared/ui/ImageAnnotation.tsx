import { createContext,useContext,useLayoutEffect,useMemo,useRef,useState,useCallback,type ReactNode } from 'react';
import { annotationPercent,type ImageDimensions,type PixelBox } from '../../core/image-annotation.ts';

export type AnnotationMode='subjects'|'related';
export type AnnotationItem=Readonly<{key:string;label:string;color:string;box:PixelBox}>;
export type AnnotationLayer=Readonly<{mode:AnnotationMode;source:string;size:ImageDimensions;items:readonly AnnotationItem[]}>;
type AnnotationContext={
  layer:AnnotationLayer|null;selected:string|null;hovered:string|null;
  publish:(layer:AnnotationLayer)=>()=>void;
  select:(key:string|null,scroll?:boolean)=>void;
  hover:(key:string|null)=>void;
};
const Context=createContext<AnnotationContext|null>(null);
export function ImageAnnotationProvider({mode,children}:{mode:AnnotationMode|null;children:ReactNode}){
  const [published,setPublished]=useState<AnnotationLayer|null>(null);
  const [selection,setSelection]=useState<{mode:AnnotationMode|null;key:string|null}>({mode:null,key:null});
  const [hovered,setHovered]=useState<string|null>(null);
  const root=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{setSelection({mode,key:null});setHovered(null);},[mode]);
  const publish=useCallback((layer:AnnotationLayer)=>{
    setPublished(layer);
    return ()=>setPublished(old=>old===layer?null:old);
  },[]);
  const layer=published?.mode===mode?published:null;
  const selected=selection.mode===mode&&layer?.items.some(i=>i.key===selection.key)?selection.key:null;
  const select=useCallback((key:string|null,scroll=false)=>{
    setSelection({mode,key});setHovered(null);
    if(scroll&&key)for(const row of root.current?.querySelectorAll<HTMLElement>('[data-annotation-key]')??[]){
      if(row.dataset.annotationKey===key){row.scrollIntoView({block:'nearest'});row.querySelector<HTMLButtonElement>('button[data-annotation-select]')?.focus({preventScroll:true});break;}
    }
  },[mode]);
  const context=useMemo(()=>({layer,selected,hovered,publish,select,hover:setHovered}),[layer,selected,hovered,publish,select]);
  return <Context.Provider value={context}><div ref={root} className="image-annotation-root">{children}</div></Context.Provider>;
}
export function useImageAnnotation(){return useContext(Context);}
export function usePublishAnnotation(layer:AnnotationLayer|null){
  const publish=useImageAnnotation()?.publish;
  useLayoutEffect(()=>layer&&publish?publish(layer):undefined,[layer,publish]);
}
export function AnnotationSelect({item,children}:{item:Pick<AnnotationItem,'key'|'label'|'color'>;children:ReactNode}){
  const context=useImageAnnotation();
  const usable=!!context?.layer?.items.some(i=>i.key===item.key);
  const active=usable&&context?.selected===item.key;
  return <button type="button" data-annotation-select className="annotation-select" aria-label={'定位 '+item.label} aria-pressed={active} disabled={!usable}
    onClick={()=>context?.select(active?null:item.key)} onPointerEnter={()=>context?.hover(item.key)} onPointerLeave={()=>context?.hover(null)}>
    <span className="annotation-dot" style={{background:item.color}}/>{children}
  </button>;
}
export function AnnotationCropSelect({item,children}:{item:Pick<AnnotationItem,'key'|'label'|'color'>;children:ReactNode}){
  const context=useImageAnnotation();
  const usable=!!context?.layer?.items.some(i=>i.key===item.key);
  const active=usable&&context?.selected===item.key;
  return <button type="button" className="annotation-crop-select" aria-label={'聚焦 '+item.label+' 的裁切預覽'} aria-pressed={active} disabled={!usable}
    style={active?{borderColor:item.color}:undefined} onClick={()=>context?.select(active?null:item.key)} onPointerEnter={()=>context?.hover(item.key)} onPointerLeave={()=>context?.hover(null)}>{children}</button>;
}
function OverlayImage({layer,alt,original,fallback}:{layer:AnnotationLayer;alt:string;original:boolean;fallback:ReactNode}){
  const context=useImageAnnotation();
  const [loaded,setLoaded]=useState(false),[failed,setFailed]=useState(false);
  const {width,height}=layer.size,ratio=width/height;
  const active=context?.hovered??context?.selected;
  const widthStyle=original?'min(100%, '+width+'px)':'min(100%, '+width+'px, '+78*ratio+'vh, '+1200*ratio+'px)';
  if(failed)return <div className="annotation-media-stack">{fallback}<span className="small muted" role="status">原圖尺寸或讀取未確認，已停用標記。</span></div>;
  return <div className="annotation-media-stack">
    <div className="annotation-stage" style={{width:widthStyle,aspectRatio:width+'/'+height}}>
      <img src={layer.source} alt={alt} className="annotation-original" referrerPolicy="no-referrer" decoding="async"
        onLoad={e=>{const ok=e.currentTarget.naturalWidth===width&&e.currentTarget.naturalHeight===height;setLoaded(ok);setFailed(!ok);}}
        onError={()=>{setLoaded(false);setFailed(true);}}/>
      {loaded&&!failed&&<div className="annotation-layer" data-testid="image-annotation-layer" data-mode={layer.mode}>
        {layer.items.map(item=>{
          const style=annotationPercent(layer.size,item.box);
          return style&&<button key={item.key} type="button" className="annotation-box" data-annotation-id={item.key} data-active={active===item.key} data-dimmed={!!active&&active!==item.key} aria-label={'定位 '+item.label} aria-pressed={context?.selected===item.key}
            style={{...style,borderColor:item.color,color:item.color}} onPointerEnter={()=>context?.hover(item.key)} onPointerLeave={()=>context?.hover(null)} onClick={()=>context?.select(item.key,true)}>
            <span style={{background:item.color}}>{item.label}</span>
          </button>;
        })}
      </div>}
    </div>
    <div className="annotation-toolbar"><span className="small muted">{layer.mode==='subjects'?'AI 主體位置提議 · 對應授權原圖':'局部區域 · 對應授權原圖'}</span><button type="button" className="button small-button" disabled={!context?.selected} onClick={()=>context?.select(null)}>顯示全部</button></div>
  </div>;
}
/** Only the active annotation tab can temporarily replace the sample with its exact original. */
export function ImageDetailImage({src,alt,original,fallback}:{src:string|null;alt:string;original:boolean;fallback?:ReactNode}){
  const layer=useImageAnnotation()?.layer;
  const plain=src?<img className={'live-original'+(original?' image-media-original':'')} src={src} alt={alt}/>:fallback??<p>沒有可讀取的授權圖片。</p>;
  return layer?<OverlayImage key={layer.mode+':'+layer.source+':'+layer.size.width+':'+layer.size.height} layer={layer} alt={alt} original={original} fallback={plain}/>:plain;
}
