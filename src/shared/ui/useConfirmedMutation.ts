import { useEffect,useRef,useState } from 'react';
import type { RequestContext,MutationOutcome } from '../../core/contracts.ts';
import { safeError } from '../../core/errors.ts';
/** Explicit user action only. Ambiguous outcomes lock this mounted workflow. */
export function useConfirmedMutation<T>() {
  const active=useRef<AbortController|null>(null),frozen=useRef(false);
  const [busy,setBusy]=useState(false),[locked,setLocked]=useState(false),[message,setMessage]=useState(''),[result,setResult]=useState<T|null>(null);
  useEffect(()=>()=>{active.current?.abort();active.current=null;},[]);
  async function submit(confirmed:boolean,action:(ctx:RequestContext)=>Promise<MutationOutcome<T>>) {
    if(!confirmed||active.current||frozen.current)return;
    const ctrl=new AbortController();active.current=ctrl;setBusy(true);setMessage('');setResult(null);
    try {const outcome=await action({signal:ctrl.signal});if(active.current!==ctrl)return;
      if(outcome.kind==='ambiguous'){frozen.current=true;setLocked(true);setMessage('結果未知；請核對後端紀錄。本工作區不會再次送出。');}
      else {setResult(outcome.value);setMessage('後端已回應。請核對結果。');}
    }catch(e){if(active.current!==ctrl)return;const error=safeError(e);if(error.code==='acceptance_unknown'){frozen.current=true;setLocked(true);}setMessage(error.message);}
    finally{if(active.current===ctrl){active.current=null;setBusy(false);}}
  }
  return {busy,locked,message,result,submit};
}
