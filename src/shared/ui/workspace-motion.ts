import { createContext,useCallback,useContext,useLayoutEffect,useRef,useState,type RefObject } from 'react';
import { workspaceGuardMs,workspaceFitDeadlineMs } from '../../core/motion.ts';
import { useMotionAllowed } from './motion.ts';

/** Presentation state only. The annotation provider remains mounted and keeps
 * its selected item and current mode; authorization remains with the caller. */
export const ImageFocusContext=createContext(false);
export function useImageFocus(){return useContext(ImageFocusContext);}
export const ImageViewScopeContext=createContext('');
export function useImageViewScope(){return useContext(ImageViewScopeContext);}

type PrepareFit=(animate:boolean)=>Animation|null;
type WorkspaceFitController={
  prepareFit:RefObject<PrepareFit|null>;
  busy:boolean;
  isMoving:()=>boolean;
};
export const WorkspaceFitContext=createContext<WorkspaceFitController|null>(null);
export function useWorkspaceFit(){return useContext(WorkspaceFitContext);}
/** Only the current, eligible media surface registers. Pending and outgoing
 * viewer layers never own preparation for the pane. */
export function useRegisterWorkspaceFit(prepare:PrepareFit,eligible=true){
  const controller=useWorkspaceFit();
  const ref=controller?.prepareFit;
  useLayoutEffect(()=>{
    if(!ref||!eligible)return;
    ref.current=prepare;
    return ()=>{if(ref.current===prepare)ref.current=null;};
  });
}

type Phase='idle'|'fit'|'layout';
type Operation={target:boolean;animation:Animation|null;timer:ReturnType<typeof setTimeout>|null};

/** Compound guarded transition. Keep the old pane geometry through Fit, then
 * commit the requested layout. No queues; a real animation completion advances
 * the first phase, with a bounded fallback for canceled/paused browser motion.
 * Scope changes and close invalidate the operation before callbacks can run. */
export function useWorkspaceToggle(initialFull=false,enabled=true,scope=''){
  const [full,setFull]=useState(initialFull),[phase,setPhase]=useState<Phase>('idle');
  const fullRef=useRef(initialFull);
  const operation=useRef<Operation|null>(null);
  const prepareFit=useRef<PrepareFit|null>(null);
  const allowed=useMotionAllowed('workspace')&&enabled;
  const isMoving=useCallback(()=>operation.current!==null,[]);
  function dispose(op:Operation){
    if(operation.current===op)operation.current=null;
    if(op.timer!==null)clearTimeout(op.timer);
    op.timer=null;
    op.animation?.cancel();op.animation=null;
  }
  function cancel(){
    if(operation.current)dispose(operation.current);
    setPhase('idle');
  }
  function commit(target:boolean){fullRef.current=target;setFull(target);}
  useLayoutEffect(()=>{
    setPhase('idle');
    return ()=>{if(operation.current)dispose(operation.current);};
  },[scope]);
  useLayoutEffect(()=>{
    const op=operation.current;
    if(!allowed&&op){dispose(op);commit(op.target);setPhase('idle');}
  },[allowed]);
  function beginLayout(op:Operation){
    if(operation.current!==op)return;
    if(op.timer!==null)clearTimeout(op.timer);
    op.timer=null;op.animation=null;
    commit(op.target);setPhase('layout');
    op.timer=setTimeout(()=>{
      if(operation.current===op){dispose(op);setPhase('idle');}
    },workspaceGuardMs());
  }
  function toggle(){
    if(operation.current)return false;
    const target=!fullRef.current;
    if(!allowed){
      prepareFit.current?.(false);
      commit(target);
      return true;
    }
    const op:Operation={target,animation:null,timer:null};
    operation.current=op;
    let animation:Animation|null=null;
    try{animation=prepareFit.current?.(true)??null;}catch{/* Fall back to the normal immediate Fit/layout path. */}
    if(!animation||animation.playState==='finished'||animation.playState==='idle'){
      beginLayout(op);return true;
    }
    op.animation=animation;setPhase('fit');
    const advance=()=>{if(operation.current===op)beginLayout(op);};
    void animation.finished.then(advance,advance);
    op.timer=setTimeout(()=>{
      if(operation.current!==op)return;
      // Fit state is already committed underneath the effect. Cancel a
      // stalled animation rather than hold the local guard indefinitely.
      animation.cancel();advance();
    },workspaceFitDeadlineMs());
    return true;
  }
  return {full,preparing:phase==='fit',moving:phase==='layout',busy:phase!=='idle',
    prepareFit,isMoving,intendedFull:()=>operation.current?.target??fullRef.current,toggle,cancel};
}
