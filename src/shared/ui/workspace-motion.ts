import { createContext,useContext,useLayoutEffect,useRef,useState } from 'react';
import { motionTiming } from '../../core/motion.ts';
import { useMotionAllowed } from './motion.ts';

/** Presentation state only. The annotation provider remains mounted and keeps
 * its selected item and current mode; authorization remains with the caller. */
export const ImageFocusContext=createContext(false);
export function useImageFocus(){return useContext(ImageFocusContext);}

/** Local guarded transition: the first action commits immediately. Repeated
 * clicks are ignored, never queued. Reduced motion cancels the visual lock. */
export function useWorkspaceToggle(){
  const [full,setFull]=useState(false),[moving,setMoving]=useState(false);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const busy=useRef(false);
  const allowed=useMotionAllowed('workspace');
  function release(){
    if(timer.current!==null)clearTimeout(timer.current);
    timer.current=null;busy.current=false;setMoving(false);
  }
  useLayoutEffect(()=>{
    if(!allowed)release();
    return ()=>{if(timer.current!==null)clearTimeout(timer.current);timer.current=null;busy.current=false;};
  },[allowed]);
  function toggle(){
    if(allowed&&busy.current)return;
    if(allowed){
      busy.current=true;setMoving(true);
      const t=motionTiming.workspace;
      timer.current=setTimeout(release,Math.max(t.cooldown,t.delay+t.duration,t.delay+t.panel));
    }
    setFull(value=>!value);
  }
  return {full,moving:allowed&&moving,toggle};
}
