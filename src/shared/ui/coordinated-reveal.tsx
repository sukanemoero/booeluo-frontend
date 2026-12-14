import { createContext,useCallback,useContext,useId,useLayoutEffect,useRef,useState,type ReactNode } from 'react';
import { revealWaitMs,motionTiming,motionEasing } from '../../core/motion.ts';
import { useMotionAllowed } from './motion.ts';

type Report=(id:string,pending:boolean|null)=>void;
export const RevealContext=createContext<Report|null>(null);

/** Register actual work, not a guess based on DOM loading text. Only the
 * initial presentation for the scope is batched; later reads are independent. */
export function useRevealPending(pending:boolean){
  const report=useContext(RevealContext),id=useId();
  useLayoutEffect(()=>{report?.(id,pending);return()=>report?.(id,null);},[report,id,pending]);
}
export function useCoordinatedReveal(primaryReady:boolean,externalPending=false,scope:string|number='initial'){
  const [tasks,setTasks]=useState<ReadonlyMap<string,boolean>>(()=>new Map());
  const [released,setReleased]=useState<{scope:string|number}|null>(null);
  const started=useRef<{scope:string|number;at:number}|null>(null);
  const allowed=useMotionAllowed('reveal');
  const report=useCallback<Report>((id,pending)=>{
    setTasks(old=>{
      if(pending===null?!old.has(id):old.get(id)===pending)return old;
      const next=new Map(old);
      if(pending===null)next.delete(id);else next.set(id,pending);
      return next;
    });
  },[]);
  const pending=externalPending||Array.from(tasks.values()).some(Boolean);
  const revealed=primaryReady&&(!allowed||released?.scope===scope);
  useLayoutEffect(()=>{
    if(!primaryReady){started.current=null;return;}
    if(!allowed){setReleased(old=>old?.scope===scope?old:{scope});return;}
    if(released?.scope===scope)return;
    if(started.current?.scope!==scope)started.current={scope,at:performance.now()};
    const wait=revealWaitMs(performance.now()-started.current.at,pending);
    if(wait<=0){setReleased({scope});return;}
    const timer=setTimeout(()=>setReleased({scope}),wait);
    return()=>clearTimeout(timer);
  },[primaryReady,allowed,pending,scope,released]);
  return {report,revealed};
}

/** Animate only a bounded natural height change of an already revealed
 * section. The real DOM is updated first; no old content is copied or retained.
 * Width changes, keyboard focus inside the section and first layout snap. */
export function StableResize({children,active=true,scope='section'}:{children:ReactNode;active?:boolean;scope?:string|number}){
  const outer=useRef<HTMLDivElement>(null),inner=useRef<HTMLDivElement>(null);
  const allowed=useMotionAllowed('resize');
  useLayoutEffect(()=>{
    const box=outer.current,content=inner.current;
    if(!box||!content||!active||!allowed||typeof ResizeObserver==='undefined'||typeof box.animate!=='function')return;
    let previous=content.getBoundingClientRect();
    let running:Animation|null=null;
    function clear(){
      running?.cancel();running=null;
      box!.removeAttribute('data-resizing-content');
    }
    const observer=new ResizeObserver(()=>{
      const next=content.getBoundingClientRect();
      const old=previous;previous=next;
      if(Math.abs(next.height-old.height)<1&&Math.abs(next.width-old.width)<1)return;
      const start=running?box.getBoundingClientRect().height:old.height;
      clear();
      if(!old.height||!next.height||Math.abs(next.width-old.width)>1||box.contains(document.activeElement)||Math.abs(next.height-start)<1||Math.abs(next.height-start)>480)return;
      box.setAttribute('data-resizing-content','true');
      const animation=box.animate([{height:start+'px'},{height:next.height+'px'}],{duration:motionTiming.resize.duration,delay:motionTiming.resize.delay,easing:motionEasing.standard,fill:'backwards'});
      running=animation;
      const done=()=>{if(running===animation){running=null;box.removeAttribute('data-resizing-content');}};
      animation.onfinish=done;animation.oncancel=done;
    });
    observer.observe(content);
    return()=>{observer.disconnect();clear();};
  },[active,allowed,scope]);
  return <div ref={outer} className="stable-resize"><div ref={inner} className="stable-resize-content">{children}</div></div>;
}
