import { useLayoutEffect,useRef,type ComponentPropsWithoutRef } from 'react';
import { motionTiming } from '../../core/motion.ts';
import { motionAllowed,useMotionAllowed } from './motion.ts';
import { usePagePresentation } from './loading-motion.tsx';
import { useGalleryReveal } from './gallery-reveal.tsx';

type Props=ComponentPropsWithoutRef<'img'>&{stagger?:boolean};
/** Authorized media only. Stagger reserves a bounded visual slot after
 * actual load, never delaying the request. Cached images follow the same
 * path, and the page floor cannot consume the gallery reveal invisibly. */
export function MotionImage({src,onLoad,onAnimationEnd,stagger=false,...props}:Props){
  const ref=useRef<HTMLImageElement>(null);
  const allowed=useMotionAllowed('gallery');
  const {pending}=usePagePresentation();
  const reserve=useGalleryReveal();
  function reveal(node:HTMLImageElement){
    if(node.dataset.motionSeen)return;
    if(stagger&&allowed&&pending)return;
    node.dataset.motionSeen='true';
    if(!motionAllowed('gallery'))return;
    if(stagger)node.style.setProperty('--gallery-reveal-delay',(reserve?.()??motionTiming.gallery.placeholderDelay)+'ms');
    node.dataset.motionReady='true';
  }
  useLayoutEffect(()=>{
    const node=ref.current;
    if(!stagger||!node)return;
    if(!allowed){delete node.dataset.motionReady;}
    if(node.complete&&node.naturalWidth>0)reveal(node);
  },[src,stagger,allowed,pending,reserve]);
  return <img {...props} ref={ref} key={src} src={src} data-gallery-stagger={stagger&&allowed?'true':undefined} onLoad={event=>{
    reveal(event.currentTarget);
    onLoad?.(event);
  }} onAnimationEnd={event=>{
    if(event.animationName==='motion-image-enter'||event.animationName==='gallery-image-enter')delete event.currentTarget.dataset.motionReady;
    onAnimationEnd?.(event);
  }}/>;
}
