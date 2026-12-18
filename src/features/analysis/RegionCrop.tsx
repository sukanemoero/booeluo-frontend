import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useInspectorCropMotion } from '../../shared/ui/inspector-motion.ts';
import { AnnotationCropSelect,type AnnotationItem } from '../../shared/ui/ImageAnnotation.tsx';
import type { Region, RegionSet } from './evidence-model.ts';
import { planRegionCrop, validRegionGeometry, REGION_CROP_THUMB_EDGE, REGION_CROP_EXPANDED_EDGE, type RegionCropPlan } from './region-crop.ts';

// Cancel obsolete original-decode work independently of presentation settings.
const regionCropDecodeDwell = 150;

type SourceState = { kind: 'unavailable' | 'loading' | 'error' } | { kind: 'ready'; image: HTMLImageElement };
export type SourceResult = { state: SourceState; retry: () => void };

/** One active decoded original per mounted gallery, shared by every region. */
export function useRegionCropSource(url: string | null): SourceResult {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ url: string; attempt: number; state: SourceState } | null>(null);
  useEffect(() => {
    setLoaded(null);
    if (!url) return;
    let active = true;
    let image:HTMLImageElement|undefined;
    // Nonessential original decode is canceled if a user merely passes
    // through the tab; the tab contents and ordinary API reads stay immediate.
    const timer=setTimeout(()=>{
      const next=new Image();image=next;
      next.decoding='async';next.referrerPolicy='no-referrer';next.src=url;
      void next.decode().then(()=>{
        if(active)setLoaded({url,attempt,state:{kind:'ready',image:next}});
      }).catch(()=>{
        if(active)setLoaded({url,attempt,state:{kind:'error'}});
      });
    },regionCropDecodeDwell);
    return ()=>{
      active=false;clearTimeout(timer);image?.removeAttribute('src');
    };
  }, [url, attempt]);
  const state: SourceState = !url ? { kind: 'unavailable' }
    : loaded?.url === url && loaded.attempt === attempt ? loaded.state : { kind: 'loading' };
  return { state, retry: () => setAttempt(n => n + 1) };
}

function useVisibleCrop() {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (typeof IntersectionObserver === 'undefined') { setVisible(true); return; }
    const observer = new IntersectionObserver(entries => {
      setVisible(entries.some(entry => entry.isIntersecting));
    }, { rootMargin: '120px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return { ref, visible };
}

export function CropCanvas({ image, plan, label }: { image: HTMLImageElement; plan: RegionCropPlan; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    setDrawn(false);
    setFailed(false);
    try {
      canvas.width = plan.width;
      canvas.height = plan.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');
      ctx.drawImage(image, plan.x, plan.y, plan.w, plan.h, 0, 0, plan.width, plan.height);
      setDrawn(true);
    } catch {
      canvas.width = 0;
      canvas.height = 0;
      setFailed(true);
    }
    // Release the backing store when the card leaves the viewport, the tab
    // changes, the revision changes, or the user closes the preview.
    return () => { canvas.width = 0; canvas.height = 0; };
  }, [image, plan]);
  return <>
    <canvas ref={ref} role="img" aria-label={label} data-testid="region-crop-canvas" data-ready={drawn ? 'true' : 'false'} hidden={!drawn}/>
    {!drawn && <span className="small muted" role="status">{failed ? '無法繪製裁切預覽。' : '裁切預覽載入中…'}</span>}
  </>;
}

/** Shared transient crop. Only visible previews allocate a bounded canvas. */
export function CropPreview({size,box,source,label,expanded=false}:{size:Pick<RegionSet,'width'|'height'>;box:Region['box'];source:SourceResult;label:string;expanded?:boolean}){
  const {ref,visible}=useVisibleCrop();
  const image=source.state.kind==='ready'?source.state.image:null;
  const valid=validRegionGeometry(size,box);
  const plan=useMemo(()=>image?planRegionCrop(size,box,image.naturalWidth,image.naturalHeight,expanded?REGION_CROP_EXPANDED_EDGE:REGION_CROP_THUMB_EDGE):null,[image,size,box,expanded]);
  const message=!valid?'區域座標或原圖尺寸無效，或超過預覽限制。':source.state.kind==='unavailable'?'無可用的相同 Revision 授權原圖。':source.state.kind==='error'?'授權原圖載入失敗。':source.state.kind==='loading'?'原圖載入中…':!plan?'原圖尺寸與 oriented source 不一致，不進行裁切。':'等待顯示預覽…';
  return <div ref={ref} className="region-crop-preview" data-testid="region-crop-preview">
    {visible&&image&&plan?<CropCanvas key={String(expanded)} image={image} plan={plan} label={'瀏覽器裁切 '+label}/>:<span className="small muted" role="status">{message}</span>}
  </div>;
}
/** Shared expandable row for detected regions and normalized subject proposals.
 * Both use the same verified source, canvas bounds and cancellable zoom. */
export function AnnotationCropRow({size,box,source,label,children,annotation,placeholder,className='',retryOnError=false}:{
  size:Pick<RegionSet,'width'|'height'>|null;
  box:Region['box']|null;
  source:SourceResult;
  label:string;
  children:ReactNode;
  annotation?:Pick<AnnotationItem,'key'|'label'|'color'>|undefined;
  placeholder?:ReactNode;
  className?:string;
  retryOnError?:boolean;
}){
  const [expanded,setExpanded]=useState(false);
  const image=source.state.kind==='ready'?source.state.image:null;
  const valid=!!(size&&box&&validRegionGeometry(size,box));
  const plan=image&&size&&box?planRegionCrop(size,box,image.naturalWidth,image.naturalHeight,REGION_CROP_THUMB_EDGE):null;
  const open=expanded&&!!plan;
  const {cardRef,capture}=useInspectorCropMotion<HTMLDivElement>(open);
  const preview=size&&box?<CropPreview size={size} box={box} source={source} label={label} expanded={open}/>:null;
  return <div ref={cardRef} className={['annotation-result-row',className].filter(Boolean).join(' ')} data-expanded={open}>
    <div className="annotation-crop-column">
      {preview?(annotation?<AnnotationCropSelect item={annotation}>{preview}</AnnotationCropSelect>:preview):placeholder}
      {plan&&<button type="button" className="button small-button" aria-pressed={open} onClick={()=>{capture();setExpanded(!open);}}>{open?'縮小預覽':'放大預覽'}</button>}
      {retryOnError&&valid&&source.state.kind==='error'&&<button type="button" className="button small-button" onClick={source.retry}>重試原圖</button>}
    </div>
    <div className="inspector-stack annotation-row-details">{children}</div>
  </div>;
}
export function RegionCropCard({set,region,source,children,selection,annotation}:{set:RegionSet;region:Region;source:SourceResult;children:ReactNode;selection?:ReactNode;annotation?:AnnotationItem}){
  return <AnnotationCropRow size={set} box={region.box} source={source} label={region.label} annotation={annotation} className="region-crop-card" retryOnError>
    {selection}{children}{region.crop&&<a className="text-link small" href={region.crop} target="_blank" rel="noreferrer">查看後端 Crop Artifact</a>}
  </AnnotationCropRow>;
}
