import { useEffect,type RefObject } from 'react';
import { motionTiming } from '../../core/motion.ts';

/** Native scrolling, native thumb dragging and stable gutter. Only the
 * visibility hint is controlled here; no synthetic wheel/scroll behavior. */
export function useAutoScrollbar(ref:RefObject<HTMLElement|null>){
  useEffect(()=>{
    const node=ref.current;if(!node)return;
    let timer:ReturnType<typeof setTimeout>|undefined;
    let dragging=false;
    function idle(){if(dragging)return;node!.removeAttribute('data-scroll-active');}
    function pulse(){
      node!.setAttribute('data-scroll-active','true');clearTimeout(timer);
      timer=setTimeout(idle,motionTiming.scrollbar.idle);
    }
    function nearThumb(event:PointerEvent){
      const rect=node!.getBoundingClientRect();
      const gutter=node!.offsetWidth-node!.clientWidth;
      return gutter>0&&event.clientX>=rect.right-gutter-2&&node!.scrollHeight>node!.clientHeight;
    }
    function move(event:PointerEvent){node!.toggleAttribute('data-scroll-thumb',nearThumb(event));}
    function down(event:PointerEvent){if(nearThumb(event)){dragging=true;pulse();}}
    function up(){if(dragging){dragging=false;pulse();}}
    function leave(){node!.removeAttribute('data-scroll-thumb');}
    node.addEventListener('scroll',pulse,{passive:true});
    node.addEventListener('pointermove',move,{passive:true});
    node.addEventListener('pointerdown',down,{passive:true});
    node.addEventListener('pointerleave',leave);
    window.addEventListener('pointerup',up);window.addEventListener('pointercancel',up);window.addEventListener('blur',up);
    return()=>{clearTimeout(timer);node.removeEventListener('scroll',pulse);node.removeEventListener('pointermove',move);node.removeEventListener('pointerdown',down);node.removeEventListener('pointerleave',leave);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up);window.removeEventListener('blur',up);node.removeAttribute('data-scroll-active');node.removeAttribute('data-scroll-thumb');};
  },[ref]);
}
