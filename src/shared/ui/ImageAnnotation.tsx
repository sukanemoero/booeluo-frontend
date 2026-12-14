import { createContext,useContext,useLayoutEffect,useMemo,useRef,useState,useCallback,type ReactNode,type CSSProperties } from 'react';
import { annotationMotion,annotationDelay } from '../../core/annotation-motion.ts';
import { annotationPercent,type ImageDimensions,type PixelBox } from '../../core/image-annotation.ts';

export type AnnotationMode='subjects'|'related';
export type AnnotationItem=Readonly<{key:string;label:string;color:string;box:PixelBox}>;
export type AnnotationLayer=Readonly<{mode:AnnotationMode;source:string;size:ImageDimensions;items:readonly AnnotationItem[]}>;
type AnnotationContext={
  mode:AnnotationMode|null;layer:AnnotationLayer|null;selected:string|null;hovered:string|null;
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
  const context=useMemo(()=>({mode,layer,selected,hovered,publish,select,hover:setHovered}),[mode,layer,selected,hovered,publish,select]);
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
function reducedMotion(){return typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;}

/** One debounced reveal per stable layer, one non-interactive outgoing layer.
 * Selection/hover are intentionally not dependencies of this scheduler. */
function useFocusMotion(layer:AnnotationLayer,active:boolean,mode:AnnotationMode|null,ready:boolean){
  const [dark,setDark]=useState(false);
  const darkRef=useRef(false);
  const [reveal,setReveal]=useState<{layer:AnnotationLayer;needsShade:boolean}|null>(null);
  const [ghost,setGhost]=useState<AnnotationLayer|null>(null);
  const last=useRef<{layer:AnnotationLayer;finishedAt:number}|null>(null);
  useLayoutEffect(()=>{
    const reduced=reducedMotion(),prior=last.current;
    last.current=null;
    setReveal(null);
    // A rapid change cancels unfinished entry rather than flashing unseen boxes.
    setGhost(!reduced&&ready&&prior&&prior.finishedAt<=performance.now()&&(!active||prior.layer!==layer)?prior.layer:null);
    const ghostTimer=setTimeout(()=>setGhost(null),annotationMotion.exit);
    let timer:ReturnType<typeof setTimeout>|undefined;
    if(!ready||!mode){
      darkRef.current=false;setDark(false);
    }else if(active){
      const start=()=>{
        const needsShade=!darkRef.current&&!reduced;
        darkRef.current=true;setDark(true);setReveal({layer,needsShade});
        const duration=reduced?0:annotationDelay(layer.items.length-1,needsShade)+annotationMotion.enter;
        last.current={layer,finishedAt:performance.now()+duration};
      };
      if(reduced)start();else timer=setTimeout(start,annotationMotion.settle);
    }
    // Switching annotation tabs can retain shade while the next verified
    // layer loads. An absent layer is released by ImageDetailImage promptly.
    return ()=>{clearTimeout(ghostTimer);if(timer!==undefined)clearTimeout(timer);};
  },[layer,active,mode,ready]);
  return {dark,reveal:reveal?.layer===layer&&active?reveal:null,ghost};
}
function GhostBoxes({layer}:{layer:AnnotationLayer}){
  return <div className="annotation-ghost" aria-hidden="true">{layer.items.map(item=>{
    const style=annotationPercent(layer.size,item.box);
    return style&&<div key={item.key} className="annotation-ghost-box" style={{...style,borderColor:item.color}}><span style={{background:item.color}}>{item.label}</span></div>;
  })}</div>;
}
function OverlayImage({layer,enabled,mode,alt,original,fallback}:{layer:AnnotationLayer;enabled:boolean;mode:AnnotationMode|null;alt:string;original:boolean;fallback:ReactNode}){
  const context=useImageAnnotation();
  const [loaded,setLoaded]=useState(false),[failed,setFailed]=useState(false);
  const {width,height}=layer.size,ratio=width/height;
  const active=context?.hovered??context?.selected;
  const motion=useFocusMotion(layer,enabled,mode,loaded&&!failed);
  const widthStyle=original?'min(100%, '+width+'px)':'min(100%, '+width+'px, '+78*ratio+'vh, '+1200*ratio+'px)';
  if(failed)return <div className="annotation-media-stack">{fallback}<span className="small muted" role="status">原圖尺寸或讀取未確認，已停用標記。</span></div>;
  return <div className="annotation-media-stack">
    <div className="annotation-stage" style={{width:widthStyle,aspectRatio:width+'/'+height}}>
      <img src={layer.source} alt={alt} className="annotation-original" referrerPolicy="no-referrer" decoding="async"
        onLoad={e=>{const ok=e.currentTarget.naturalWidth===width&&e.currentTarget.naturalHeight===height;setLoaded(ok);setFailed(!ok);}}
        onError={()=>{setLoaded(false);setFailed(true);}}/>
      <div className="annotation-shade" data-dark={motion.dark} aria-hidden="true"/>
      {motion.ghost&&<GhostBoxes key={motion.ghost.mode} layer={motion.ghost}/>}
      {loaded&&!failed&&enabled&&<div className="annotation-layer" key={layer.mode} data-testid="image-annotation-layer" data-mode={layer.mode} data-revealed={!!motion.reveal}>
        {layer.items.map((item,index)=>{
          const style=annotationPercent(layer.size,item.box);
          if(!style)return null;
          const delay=annotationDelay(index,motion.reveal?.needsShade??true);
          return <button key={item.key} type="button" className="annotation-box" data-annotation-id={item.key} data-active={active===item.key} data-dimmed={!!active&&active!==item.key} aria-label={'定位 '+item.label} aria-pressed={context?.selected===item.key}
            tabIndex={motion.reveal?0:-1} style={{...style,color:item.color,'--annotation-delay':delay+'ms'} as CSSProperties} onPointerEnter={()=>context?.hover(item.key)} onPointerLeave={()=>context?.hover(null)} onClick={()=>context?.select(item.key,true)}>
            <span className="annotation-ink" aria-hidden="true"><span className="annotation-flash"/><span className="annotation-label" style={{background:item.color}}>{item.label}</span></span>
          </button>;
        })}
      </div>}
    </div>
    {enabled&&<div className="annotation-toolbar"><span className="small muted">{layer.mode==='subjects'?'AI 主體位置提議 · 對應授權原圖':'局部區域 · 對應授權原圖'}</span><button type="button" className="button small-button" disabled={!context?.selected} onClick={()=>context?.select(null)}>顯示全部</button></div>}
  </div>;
}
/** Keep only an already verified, same-media layer briefly for exit animation.
 * Concealment/deletion unmounts this component; a same-mode invalidation or
 * changed media identity never retains its prior original. */
export function ImageDetailImage({src,alt,original,fallback}:{src:string|null;alt:string;original:boolean;fallback?:ReactNode}){
  const context=useImageAnnotation(),layer=context?.layer??null,mode=context?.mode??null;
  const [cached,setCached]=useState<{layer:AnnotationLayer;src:string|null}|null>(null);
  useLayoutEffect(()=>{
    if(layer){if(cached?.layer!==layer||cached.src!==src)setCached({layer,src});return;}
    if(!cached)return;
    if(cached.src!==src||cached.layer.mode===mode||reducedMotion()){setCached(null);return;}
    const timer=setTimeout(()=>setCached(null),annotationMotion.restore);
    return ()=>clearTimeout(timer);
  },[layer,mode,src,cached]);
  const plain=src?<img className={'live-original'+(original?' image-media-original':'')} src={src} alt={alt}/>:fallback??<p>沒有可讀取的授權圖片。</p>;
  const shown=layer??(cached&&cached.src===src&&cached.layer.mode!==mode&&!reducedMotion()?cached.layer:null);
  return shown?<OverlayImage key={shown.source+':'+shown.size.width+':'+shown.size.height} layer={shown} enabled={!!layer} mode={mode} alt={alt} original={original} fallback={plain}/>:plain;
}
