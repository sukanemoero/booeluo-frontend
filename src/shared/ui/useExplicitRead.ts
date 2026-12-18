import { useEffect, useRef, useState } from 'react';
import { safeError } from '../../core/errors.ts';
import type { RequestContext } from '../../core/contracts.ts';
export type ReadState<T> = { phase:'idle'|'loading' } | { phase:'ready'; data:T } | { phase:'error'; message:string };
/** Only user-triggered reads; abort obsolete reads and suppress late updates. */
export function useExplicitRead<T>() {
  const [state,setState]=useState<ReadState<T>>({phase:'idle'});
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>{ active.current?.abort(); active.current=null; },[]);
  function clear() { active.current?.abort(); active.current=null; setState({phase:'idle'}); }
  async function load(read:(ctx:RequestContext)=>Promise<T>) {
    active.current?.abort(); const controller=new AbortController(); active.current=controller; setState({phase:'loading'});
    try { const data=await read({signal:controller.signal}); if(active.current===controller&&!controller.signal.aborted)setState({phase:'ready',data}); }
    catch(e){if(active.current===controller&&!controller.signal.aborted)setState({phase:'error',message:safeError(e).message});}
  }
  return { state, load, clear };
}
