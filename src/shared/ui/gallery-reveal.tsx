import { createContext,useContext,useRef,useCallback,type ReactNode } from 'react';
import { galleryStaggerWaitMs } from '../../core/motion.ts';

const GalleryRevealContext=createContext<(()=>number)|null>(null);
/** A collection-local ready queue; no per-list request serialization. */
export function GalleryRevealProvider({children}:{children:ReactNode}){
  const last=useRef<number|null>(null);
  const reserve=useCallback(()=>{
    const now=performance.now();
    const delay=galleryStaggerWaitMs(now,last.current);
    last.current=now+delay;
    return delay;
  },[]);
  return <GalleryRevealContext.Provider value={reserve}>{children}</GalleryRevealContext.Provider>;
}
export function useGalleryReveal(){return useContext(GalleryRevealContext);}
