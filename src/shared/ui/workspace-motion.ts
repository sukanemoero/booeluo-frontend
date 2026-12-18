import { createContext,useCallback,useContext,useLayoutEffect,useRef,useState } from 'react';
import { workspaceGuardMs } from '../../core/motion.ts';
import { useMotionAllowed } from './motion.ts';

/** Presentation state only; media authorization remains with the caller. */
export const ImageFocusContext=createContext(false);
export function useImageFocus(){return useContext(ImageFocusContext);}
export const ImageViewScopeContext=createContext('');
export function useImageViewScope(){return useContext(ImageViewScopeContext);}

type WorkspaceMotionState={busy:boolean;isMoving:()=>boolean};
export const WorkspaceMotionContext=createContext<WorkspaceMotionState|null>(null);
export function useWorkspaceMotion(){return useContext(WorkspaceMotionContext);}

/** A pane toggle is one guarded layout transition. No preliminary Fit,
 * queued toggle or stored zoom. Both viewers keep their own image-space
 * view while the grid changes. */
export function useWorkspaceToggle(initialFull=false,enabled=true,scope=''){
  const [full,setFull]=useState(initialFull),[moving,setMoving]=useState(false);
  const fullRef=useRef(initialFull);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const allowed=useMotionAllowed('workspace')&&enabled;
  const isMoving=useCallback(()=>timer.current!==null,[]);
  function release(){
    if(timer.current!==null)clearTimeout(timer.current);
    timer.current=null;
  }
  function cancel(){release();setMoving(false);}
  useLayoutEffect(()=>{
    setMoving(false);
    return release;
  },[scope]);
  useLayoutEffect(()=>{if(!allowed)cancel();},[allowed]);
  function toggle(){
    if(timer.current!==null)return false;
    const target=!fullRef.current;
    if(allowed){
      timer.current=setTimeout(()=>{timer.current=null;setMoving(false);},workspaceGuardMs());
      setMoving(true);
    }
    fullRef.current=target;setFull(target);
    return true;
  }
  return {full,moving:allowed&&moving,busy:allowed&&moving,isMoving,toggle,cancel};
}
