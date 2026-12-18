import { motionTiming, type MotionEffect } from '../../core/motion.ts';
import { motionAllowed } from './motion.ts';
import { useLayoutEffect,useRef } from 'react';
import { cropPreviewFlip,inspectorMotion,inspectorSlideOffset } from '../../core/inspector-motion.ts';

/** One cancellable browser animation; no React update per frame. */
function playMotion(effect:MotionEffect,node:HTMLElement,frames:Keyframe[],duration:number,delay=0):(()=>void)|undefined{
  const preference=window.matchMedia('(prefers-reduced-motion: reduce)');
  if(!motionAllowed(effect)||typeof node.animate!=='function')return;
  const motion=node.animate(frames,{duration,delay,easing:inspectorMotion.easing,fill:'backwards'});
  const detach=()=>preference.removeEventListener('change',changed);
  const cancel=()=>{detach();motion.cancel();};
  const changed=()=>{if(preference.matches)cancel();};
  preference.addEventListener('change',changed);
  motion.addEventListener('finish',detach,{once:true});
  motion.addEventListener('cancel',detach,{once:true});
  return cancel;
}

/** Content is committed immediately and remains visible during the delay.
 * A new selection cancels the pending/running transform. No outgoing subtree. */
export function useInspectorTabSlide(tab:string,order:readonly string[]){
  const ref=useRef<HTMLDivElement>(null);
  const previous=useRef(tab);
  useLayoutEffect(()=>{
    const offset=inspectorSlideOffset(order,previous.current,tab);
    previous.current=tab;
    const node=ref.current;
    if(!node||!offset)return;
    return playMotion('inspectorTab',node,[{transform:'translateX('+offset+'px)'},{transform:'none'}],inspectorMotion.tabDuration,inspectorMotion.tabDelay);
  },[tab,order]);
  return ref;
}

/** First/last geometry is read once per toggle. The real flex layout changes
 * immediately; only the existing preview is transformed for visual continuity. */
export function useInspectorCropMotion<T extends HTMLElement = HTMLElement>(expanded:boolean){
  const cardRef=useRef<T>(null);
  const first=useRef<DOMRect|null>(null);
  const running=useRef<(()=>void)|undefined>(undefined);
  const capture=()=>{
    const node=cardRef.current?.querySelector<HTMLElement>('.region-crop-preview');
    first.current=node&&motionAllowed('inspectorCrop')&&typeof node.animate==='function'?node.getBoundingClientRect():null;
    // Read the current visual rect before interrupting a previous animation.
    running.current?.();
    running.current=undefined;
  };
  useLayoutEffect(()=>{
    const before=first.current;
    first.current=null;
    const node=cardRef.current?.querySelector<HTMLElement>('.region-crop-preview');
    if(!before||!node)return;
    const flip=cropPreviewFlip(before,node.getBoundingClientRect());
    if(!flip)return;
    const cancel=playMotion('inspectorCrop',node,[{transform:'translate('+flip.x+'px, '+flip.y+'px) scale('+flip.scale+')',transformOrigin:'center center'},{transform:'none',transformOrigin:'center center'}],inspectorMotion.cropDuration,motionTiming.inspectorCrop.delay);
    running.current=cancel;
    return ()=>{cancel?.();if(running.current===cancel)running.current=undefined;};
  },[expanded]);
  return {cardRef,capture};
}
