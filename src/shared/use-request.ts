import { useCallback, useEffect, useState } from 'react';
import { safeError, type AppError } from '../core/errors.ts';
export type RequestState<T> = Readonly<{
  phase: 'loading';
  data: null;
  error: null;
}> | Readonly<{
  phase: 'success';
  data: T;
  error: null;
}> | Readonly<{
  phase: 'error';
  data: null;
  error: AppError;
}>;
/** Feature hooks supply a stable useCallback loader. Teardown invalidates late results. */
export function useRequest<T>(load: (signal: AbortSignal) => Promise<T>): RequestState<T> & {
  refresh: () => void;
} {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<RequestState<T>>({ phase: 'loading', data: null, error: null });
  useEffect(() => {
    let current = true;
    const controller = new AbortController();
    setState({ phase: 'loading', data: null, error: null });
    void Promise.resolve().then(() => load(controller.signal)).then((data) => {
      if (current)
        setState({ phase: 'success', data, error: null });
    }, (error: unknown) => {
      if (current)
        setState({ phase: 'error', data: null, error: safeError(error) });
    });
    return () => { current = false; controller.abort(); };
  }, [load, attempt]);
  const refresh = useCallback(() => setAttempt((value) => value + 1), []);
  return { ...state, refresh };
}

/** Same-loader refresh preserves its last successful snapshot until the new
 * read settles. A different loader (scope/filter/identity) starts empty.
 * Retained data is display-only while checking; callers must gate writes.
 * Errors clear data, including media authorization/identity failures. */
export function useRefreshingRequest<T>(load:(signal:AbortSignal)=>Promise<T>):RequestState<T>&{checking:boolean;refresh:()=>void}{
  const [attempt,setAttempt]=useState(0);
  const [snapshot,setSnapshot]=useState<{load:typeof load;attempt:number;state:RequestState<T>}>(()=>({load,attempt:-1,state:{phase:'loading',data:null,error:null}}));
  const checking=snapshot.load!==load||snapshot.attempt!==attempt;
  const state:RequestState<T>=snapshot.load===load&&(!checking||snapshot.state.phase==='success')?snapshot.state:{phase:'loading',data:null,error:null};
  useEffect(()=>{
    const controller=new AbortController();
    let active=true;
    void Promise.resolve().then(()=>load(controller.signal)).then(data=>{
      if(active&&!controller.signal.aborted)setSnapshot({load,attempt,state:{phase:'success',data,error:null}});
    },error=>{
      if(active&&!controller.signal.aborted)setSnapshot({load,attempt,state:{phase:'error',data:null,error:safeError(error)}});
    });
    return ()=>{active=false;controller.abort();};
  },[load,attempt]);
  const refresh=useCallback(()=>setAttempt(n=>n+1),[]);
  return {...state,checking,refresh};
}
