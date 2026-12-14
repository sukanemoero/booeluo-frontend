import { createContext,useContext,useLayoutEffect,useRef,useState } from 'react';
import { workspaceGuardMs } from '../../core/motion.ts';
import { useMotionAllowed } from './motion.ts';

/** Presentation state only. The annotation provider remains mounted and keeps
 * its selected item and current mode; authorization remains with the caller. */
export const ImageFocusContext=createContext(false);
export function useImageFocus(){return useContext(ImageFocusContext);}
// A tab/route change resets presentation zoom even if both tabs are unlocked.
export const ImageViewScopeContext=createContext('');
export function useImageViewScope(){return useContext(ImageViewScopeContext);}

/** Local guarded transition: the first action commits immediately. Repeated
 * clicks are ignored, never queued. Reduced motion cancels the visual lock. */
export function useWorkspaceToggle(initialFull=false,enabled=true){
  const [full,setFull]=useState(initialFull),[moving,setMoving]=useState(false);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const busy=useRef(false);
  const allowed=useMotionAllowed('workspace')&&enabled;
  function release(){
    if(timer.current!==null)clearTimeout(timer.current);
    timer.current=null;busy.current=false;setMoving(false);
  }
  useLayoutEffect(()=>{
    if(!allowed)release();
    return ()=>{if(timer.current!==null)clearTimeout(timer.current);timer.current=null;busy.current=false;};
  },[allowed]);
  function toggle(){
    if(allowed&&busy.current)return false;
    if(allowed){
      busy.current=true;setMoving(true);
      timer.current=setTimeout(release,workspaceGuardMs());
    }
    setFull(value=>!value);
    return true;
  }
  return {full,moving:allowed&&moving,isMoving:()=>allowed&&busy.current,toggle};
}
