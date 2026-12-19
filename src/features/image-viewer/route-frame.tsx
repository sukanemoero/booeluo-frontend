import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Link, useNavigation } from '../../shared/navigation.tsx';
import './viewer.css';
import { BrandedLoading,PagePresentationProvider,useLoadingPresence,useMinimumLoading,type PagePresentation } from '../../shared/ui/loading-motion.tsx';
import { useMotionAllowed } from '../../shared/ui/motion.ts';
import { motionTiming } from '../../core/motion.ts';

type RouteEntry = Readonly<{ key: string; location: string }>;
type ReturnPair = Readonly<{ origin: RouteEntry; detail: RouteEntry; scroll: number }>;
const same = (a: RouteEntry, b: RouteEntry) => a.key === b.key && a.location === b.location;
type RouteContext = Readonly<{ active: boolean; presenting:boolean; openDetail: ((href: string) => void) | null; returnToViewer: (() => void) | null }>;
const Context = createContext<RouteContext>({ active: true, presenting:false, openDetail: null, returnToViewer: null });
export function useViewerRoute() { return useContext(Context); }

/** The incoming route mounts immediately. Its explicitly marked primary
 * fallback extends the initial floor, but optional panels/refreshes never
 * rearm the whole-page loader after the first reveal. */
function RoutePresentationFrame({entry,active,returnToViewer,openDetail,minimumPending,enabled,variant,legacyFade,children}:{
  entry:RouteEntry;active:boolean;returnToViewer:RouteContext['returnToViewer'];openDetail:RouteContext['openDetail'];
  minimumPending:boolean;enabled:boolean;variant:PagePresentation['variant'];legacyFade:'in'|'page';children:ReactNode;
}){
  const [primary,setPrimary]=useState<ReadonlySet<string>>(()=>new Set());
  const [armed,setArmed]=useState(minimumPending);
  const reportPrimary=useCallback((id:string,pending:boolean)=>{
    setPrimary(old=>{
      if(old.has(id)===pending)return old;
      const next=new Set(old);
      if(pending)next.add(id);else next.delete(id);
      return next;
    });
  },[]);
  const pending=active&&enabled&&(minimumPending||(armed&&primary.size>0));
  useLayoutEffect(()=>{
    if(!active||!enabled){setArmed(false);return;}
    if(minimumPending){setArmed(true);return;}
    if(primary.size===0)setArmed(false);
  },[active,enabled,minimumPending,primary.size]);
  const phase=useLoadingPresence(entry.key,pending,active&&enabled,motionTiming.loading.fadeOut);
  // Gallery starts its visible gray/reveal sequence after the loader exit;
  // authorized image requests are already mounted behind the overlay.
  const presenting=pending||phase==='exit';
  return <Context.Provider value={{active,presenting,openDetail,returnToViewer}}>
    <div className="viewer-route-frame" hidden={!active} inert={!active} data-route-loading={pending} aria-busy={pending} data-route-fade={active&&!enabled?legacyFade:'none'}>
      <PagePresentationProvider pending={presenting} variant={variant} reportPrimary={reportPrimary}>
        <div className="route-transition-content" inert={pending} aria-hidden={pending||undefined}>{children}</div>
        {phase!=='hidden'&&<div className="route-loading-overlay" data-loading-phase={phase} aria-hidden={phase==='exit'||undefined} inert={phase==='exit'}>
          <BrandedLoading variant={variant}/>
        </div>}
      </PagePresentationProvider>
    </div>
  </Context.Provider>;
}

/** Retain at most two inert source pages for exact, contiguous history entries. */
export function ViewerRouteFrame({ renderPage,presentation }: { renderPage: (location: string) => ReactNode;presentation:(location:string)=>PagePresentation }) {
  const navigation = useNavigation();
  const getEntry = useMemo(() => {
    let entry: RouteEntry | undefined;
    return () => {
      // A popstate changes both values. Keep them in one snapshot so an
      // intermediate render cannot discard the retained viewer route.
      const location = navigation.getLocation();
      const key = navigation.getEntryKey?.() ?? location;
      if (!entry || entry.key !== key || entry.location !== location) entry = { key, location };
      return entry;
    };
  }, [navigation]);
  const actual = useSyncExternalStore(navigation.subscribe, getEntry);
  const { key, location } = actual;
  const pageMotion=useMotionAllowed('page'),loadingMotion=useMotionAllowed('loading');
  const minimumPending=useMinimumLoading(presentation(location).identity,pageMotion&&loadingMotion,motionTiming.page.minLoading);
  const [pairs,setPairs]=useState<readonly ReturnPair[]>([]);
  const chain=pairs.length?[pairs[0]!.origin,...pairs.map(p=>p.detail)]:[];
  const actualIndex=chain.findIndex(e=>same(e,actual));
  const valid=actualIndex>=0;
  // The URL and active history entry commit immediately. Only the incoming
  // content has a visual floor; retained history identity is never delayed.
  useLayoutEffect(()=>{if(pairs.length&&!valid)setPairs([]);},[pairs,valid]);
  useLayoutEffect(()=>{
    if(!valid)return;
    const saved=pairs.find(p=>same(p.origin,actual));
    if(!saved)return;
    const frame=requestAnimationFrame(()=>window.scrollTo({top:saved.scroll}));
    return ()=>cancelAnimationFrame(frame);
  },[pairs,valid,key,location]);
  function openDetail(href: string) {
    if (!navigation.getEntryKey || !navigation.back) { navigation.navigate(href); return; }
    const origin = { key: navigation.getEntryKey(), location: navigation.getLocation() };
    const scroll = window.scrollY;
    // The route notification and retained-source identity must commit together.
    // This is called from an explicit link action, never a render/effect.
    flushSync(() => {
      navigation.navigate(href);
      const next={origin,detail:{key:navigation.getEntryKey!(),location:navigation.getLocation()},scroll};
      setPairs(old=>{
        const index=old.findIndex(p=>same(p.detail,origin));
        return [...(index>=0?old.slice(0,index+1):[]),next].slice(-2);
      });
    });
  }
  const entries=valid?chain.slice(0,actualIndex+1):[actual];
  return <>{entries.map(entry => {
    const active=same(entry,actual);
    const returning=valid&&active&&pairs.some(p=>same(entry,p.detail));
    const variant=presentation(entry.location).variant;
    return <RoutePresentationFrame key={entry.key} entry={entry} active={active} minimumPending={active&&minimumPending}
      enabled={pageMotion&&loadingMotion} variant={variant} legacyFade={valid?'in':'page'}
      openDetail={openDetail} returnToViewer={returning&&navigation.back?()=>navigation.back!():null}>
      {renderPage(entry.location)}
    </RoutePresentationFrame>;
  })}</>;
}

export function ViewerBackLink({ className, children, fallbackHref='/posts',returnLabel='返回圖片瀏覽器' }: { className?: string; children: ReactNode; fallbackHref?:string;returnLabel?:string }) {
  const { returnToViewer } = useViewerRoute();
  return returnToViewer ? <button type="button" className={(className ?? 'text-link')+' viewer-back-link'} onClick={returnToViewer}>{returnLabel}</button> : <Link className={className ?? 'text-link'} href={fallbackHref}>{children}</Link>;
}
