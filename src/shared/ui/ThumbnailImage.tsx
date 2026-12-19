import { useEffect,useRef,useState,type ComponentPropsWithoutRef,type ReactNode,type SyntheticEvent } from 'react';
import { MotionImage } from './MotionImage.tsx';

type State=Readonly<{key:string;index:number;retried:boolean}>;
const initial=(key:string):State=>({key,index:0,retried:false});

/** Only already permitted thumbnail URLs. Keep a working source mounted
 * during refresh. Try the next advertised source, then one bounded retry.
 * A new authorized observation can restart an exhausted sequence.
 * Concealment and scope changes cancel retries. Never preload originals. */
export function useThumbnailSource(sources:readonly (string|null|undefined)[],observation?:unknown,scope=''){
  const paths=Array.from(new Set(sources.filter((path):path is string=>!!path)));
  const key=JSON.stringify([scope,paths]);
  const [state,setState]=useState<State>(()=>initial(key));
  const current=state.key===key?state:initial(key);
  const src=paths[current.index]??null;
  const lastObservation=useRef(observation);
  useEffect(()=>{setState(old=>old.key===key?old:initial(key));},[key]);
  useEffect(()=>{
    if(lastObservation.current===observation)return;
    lastObservation.current=observation;
    setState(old=>old.key===key&&paths.length>0&&old.index>=paths.length?initial(key):old);
  },[observation,key,paths.length]);
  useEffect(()=>{
    if(src||!paths.length||current.retried)return;
    const timer=setTimeout(()=>setState(old=>old.key===key&&!old.retried&&old.index>=paths.length?{key,index:0,retried:true}:old),1500);
    return()=>clearTimeout(timer);
  },[key,src,paths.length,current.retried]);
  function onError(event:SyntheticEvent<HTMLImageElement>){
    if(!event.currentTarget.isConnected)return;
    setState(old=>{
      const active=old.key===key?old:initial(key);
      return active.index===current.index?{...active,index:active.index+1}:old;
    });
  }
  return {src,onError};
}
type Props=Omit<ComponentPropsWithoutRef<'img'>,'src'|'onError'> & {
  sources:readonly (string|null|undefined)[];observation?:unknown;scope?:string;fallback:ReactNode;stagger?:boolean;
};
export function ThumbnailImage({sources,observation,scope,fallback,...props}:Props){
  const {src,onError}=useThumbnailSource(sources,observation,scope);
  return src?<MotionImage key={(scope??'')+':'+src} {...props} src={src} onError={onError}/>:fallback;
}
