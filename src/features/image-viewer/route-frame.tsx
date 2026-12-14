import { createContext, useContext, useLayoutEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Link, useNavigation } from '../../shared/navigation.tsx';
import { reducedViewerMotion, viewerMotion } from './interaction.ts';
import './viewer.css';

type RouteEntry = Readonly<{ key: string; location: string }>;
type ReturnPair = Readonly<{ origin: RouteEntry; detail: RouteEntry; scroll: number }>;
const same = (a: RouteEntry, b: RouteEntry) => a.key === b.key && a.location === b.location;
type RouteContext = Readonly<{ active: boolean; openDetail: ((href: string) => void) | null; returnToViewer: (() => void) | null }>;
const Context = createContext<RouteContext>({ active: true, openDetail: null, returnToViewer: null });
export function useViewerRoute() { return useContext(Context); }

/** Retain at most two inert source pages for exact, contiguous history entries. */
export function ViewerRouteFrame({ renderPage }: { renderPage: (location: string) => ReactNode }) {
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
  const [shown, setShown] = useState<RouteEntry>(actual);
  const [pairs,setPairs]=useState<readonly ReturnPair[]>([]);
  const chain=pairs.length?[pairs[0]!.origin,...pairs.map(p=>p.detail)]:[];
  const actualIndex=chain.findIndex(e=>same(e,actual));
  const valid=actualIndex>=0;
  const crossing=valid&&!same(shown,actual)&&chain.some(e=>same(e,shown))&&!reducedViewerMotion();
  const displayed = crossing ? shown : actual;
  useLayoutEffect(() => {
    if (!crossing) { if (!same(shown, actual)) setShown(actual); return; }
    const timer = setTimeout(() => setShown(actual), viewerMotion.fadeOut);
    return () => clearTimeout(timer);
  }, [key, location, shown, crossing]);
  useLayoutEffect(()=>{if(pairs.length&&!valid)setPairs([]);},[pairs,valid]);
  useLayoutEffect(()=>{
    if(!valid||crossing||!same(displayed,actual))return;
    const saved=pairs.find(p=>same(p.origin,actual));
    if(!saved)return;
    const frame=requestAnimationFrame(()=>window.scrollTo({top:saved.scroll}));
    return ()=>cancelAnimationFrame(frame);
  },[pairs,valid,displayed.key,displayed.location,crossing,key,location]);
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
  const displayedIndex=chain.findIndex(e=>same(e,displayed));
  const entries=valid&&displayedIndex>=0?chain.slice(0,displayedIndex+1):[displayed];
  return <>{entries.map(entry => {
    const visible = same(entry, displayed);
    const active = visible && !crossing && same(entry, actual);
    const returning=valid&&active&&pairs.some(p=>same(entry,p.detail));
    return <Context.Provider key={entry.key} value={{ active, openDetail, returnToViewer: returning && navigation.back ? () => navigation.back!() : null }}>
      <div className="viewer-route-frame" hidden={!visible} inert={!active} data-route-fade={visible && valid ? crossing ? 'out' : 'in' : 'none'}>
        {renderPage(entry.location)}
      </div>
    </Context.Provider>;
  })}</>;
}

export function ViewerBackLink({ className, children, fallbackHref='/posts',returnLabel='返回圖片瀏覽器' }: { className?: string; children: ReactNode; fallbackHref?:string;returnLabel?:string }) {
  const { returnToViewer } = useViewerRoute();
  return returnToViewer ? <button type="button" className={(className ?? 'text-link')+' viewer-back-link'} onClick={returnToViewer}>{returnLabel}</button> : <Link className={className ?? 'text-link'} href={fallbackHref}>{children}</Link>;
}
