import { useLayoutEffect, useRef } from 'react';
import { motionEasing, motionLimits, motionTiming } from '../../core/motion.ts';
import { useMotionAllowed } from '../../shared/ui/motion.ts';

type Position = { node: HTMLLIElement; top: number };

/** FLIP only surviving queue rows on structural changes. Live progress and
 * row disclosure height updates are not list changes. Removed rows disappear
 * immediately; there is no retained media, event queue or interaction guard. */
export function useQueueListMotion(present:boolean) {
  const ref=useRef<HTMLUListElement>(null);
  const allowed=useMotionAllowed('list');
  useLayoutEffect(()=>{
    const list=ref.current;
    if(!present||!allowed||!list||typeof MutationObserver==='undefined'||typeof ResizeObserver==='undefined')return;
    const running=new Map<HTMLLIElement,Animation>();
    let previous=new Map<string,Position>();
    let order:string[]=[];
    let initialized=false;
    function cancelAll(){
      for(const animation of running.values())animation.cancel();
      running.clear();
    }
    function update(){
      if(!list)return;
      const rows=Array.from(list.querySelectorAll<HTMLLIElement>(':scope > li[data-motion-row]'));
      if(rows.length>motionLimits.listRows||rows.some(row=>row.classList.contains('is-transitioning'))){
        cancelAll();previous.clear();order=[];initialized=false;return;
      }
      const nextOrder=rows.map(row=>row.dataset.motionRow!);
      const next=new Map<string,Position>(nextOrder.map((key,i)=>[key,{node:rows[i]!,top:rows[i]!.offsetTop}]));
      const changed=initialized&&(nextOrder.length!==order.length||nextOrder.some((key,i)=>key!==order[i]));
      if(changed){
        const starts=new Map<HTMLLIElement,number>();
        for(const [key,position] of next){
          const old=previous.get(key);
          if(!old||old.node!==position.node)continue;
          let translation=0;
          if(running.has(position.node)&&typeof DOMMatrixReadOnly!=='undefined'){
            try{
              const transform=getComputedStyle(position.node).transform;
              if(transform!=='none')translation=new DOMMatrixReadOnly(transform).m42;
            }catch{/* use previous layout position */}
          }
          const delta=old.top+translation-position.top;
          if(Math.abs(delta)>=1&&Math.abs(delta)<=motionLimits.listDistance)starts.set(position.node,delta);
        }
        cancelAll();
        for(const [node,delta] of starts){
          if(typeof node.animate!=='function')continue;
          const animation=node.animate([{transform:'translateY('+delta+'px)'},{transform:'none'}],{
            duration:motionTiming.list.reflow,delay:motionTiming.list.delay,easing:motionEasing.standard,fill:'backwards'
          });
          running.set(node,animation);
          const forget=()=>{if(running.get(node)===animation)running.delete(node);};
          animation.onfinish=forget;animation.oncancel=forget;
        }
      }
      previous=next;order=nextOrder;initialized=true;
    }
    update();
    const mutation=new MutationObserver(records=>{
      if(records.some(record=>record.type==='childList'&&record.target===list||record.type==='attributes'&&record.target instanceof HTMLElement&&record.target.parentElement===list))update();
    });
    mutation.observe(list,{childList:true,subtree:true,attributes:true,attributeFilter:['data-motion-phase']});
    const resize=new ResizeObserver(()=>update());resize.observe(list);
    return ()=>{mutation.disconnect();resize.disconnect();cancelAll();};
  },[present,allowed]);
  return ref;
}
