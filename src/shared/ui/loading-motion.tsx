import { createContext,useContext,useLayoutEffect,useRef,useState,type ReactNode } from 'react';
import { minimumLoadingWaitMs } from '../../core/motion.ts';
import { t } from '../text.ts';
import './loading-motion.css';

export type LoadingVariant='relay'|'monogram'|'focus';
export type PagePresentation=Readonly<{identity:string;variant:LoadingVariant}>;
const PagePresentationContext=createContext<{pending:boolean;variant:LoadingVariant}>({pending:false,variant:'monogram'});
export function usePagePresentation(){return useContext(PagePresentationContext);}
export function PagePresentationProvider({pending,variant,children}:{pending:boolean;variant:LoadingVariant;children:ReactNode}){
  return <PagePresentationContext.Provider value={{pending,variant}}>{children}</PagePresentationContext.Provider>;
}

/** Latest scope wins. Starts alongside real work; disabling motion releases
 * the floor without restarting it on re-enable. No network or security gate. */
export function useMinimumLoading(scope:string|number,enabled:boolean,minimum:number):boolean{
  const run=useRef<{scope:string|number;at:number;done:boolean}|null>(null);
  const [finished,setFinished]=useState<{scope:string|number;done:boolean}>(()=>({scope,done:!enabled}));
  useLayoutEffect(()=>{
    if(run.current?.scope!==scope)run.current={scope,at:performance.now(),done:false};
    const current=run.current;
    const settle=()=>{
      if(run.current!==current)return;
      current.done=true;
      setFinished(old=>old.scope===scope&&old.done?old:{scope,done:true});
    };
    if(!enabled||current.done){settle();return;}
    const wait=minimumLoadingWaitMs(performance.now()-current.at,minimum);
    if(wait===0){settle();return;}
    setFinished(old=>old.scope===scope&&!old.done?old:{scope,done:false});
    const timer=setTimeout(settle,wait);
    return()=>clearTimeout(timer);
  },[scope,enabled,minimum]);
  return enabled&&(finished.scope!==scope||!finished.done);
}

const glyph='M9 8v16h7a6 6 0 0 0 0-12h-3V8zm4 8h3a2 2 0 1 1 0 4h-3z';

/** Original booeluo favicon glyph, plus the selected semantic/visual motifs.
 * SVG is decorative; the caller exposes exactly one truthful status label. */
export function BrandedLoader({variant='monogram'}:{variant?:LoadingVariant}){
  return <svg className="branded-loader" data-loading-variant={variant} viewBox="0 0 160 126" aria-hidden="true" focusable="false">
    {variant==='relay'?<>
      <g className="loader-network" fill="none"><path d="M80 63L33 29L119 21L80 63L134 89L80 109L80 63L25 90L33 29"/></g>
      <g className="loader-flow" fill="none" strokeLinecap="round">
        <path className="loader-beat-a" pathLength="100" d="M80 63L33 29L119 21"/>
        <path className="loader-beat-b" pathLength="100" d="M80 63L134 89L80 109"/>
        <path className="loader-beat-c" pathLength="100" d="M80 63L25 90L33 29"/>
      </g>
      <g className="loader-nodes"><circle className="loader-beat-a" cx="33" cy="29" r="4"/><circle className="loader-beat-b" cx="119" cy="21" r="3"/><circle className="loader-beat-c" cx="134" cy="89" r="4"/><circle className="loader-beat-b" cx="80" cy="109" r="3"/><circle className="loader-beat-a" cx="25" cy="90" r="3"/></g>
      <rect x="64" y="47" width="32" height="32" rx="7" className="loader-brand"/>
      <path transform="translate(64 47)" d={glyph} className="loader-glyph"/>
    </>:variant==='monogram'?<>
      <rect x="43" y="26" width="74" height="74" rx="18" className="loader-brand"/>
      <rect className="loader-monogram-outline" pathLength="100" x="43" y="26" width="74" height="74" rx="18" fill="none"/>
      <path className="loader-glyph loader-monogram-glyph" transform="translate(43 26) scale(2.3125)" d={glyph}/>
      <path className="loader-monogram-line" d="M62 107H98" fill="none" strokeLinecap="round"/>
    </>:<>
      <rect x="47" y="30" width="66" height="66" rx="5" className="loader-picture-bg"/>
      <g className="loader-focus-picture"><circle cx="94" cy="46" r="7"/><path d="M48 89L67 61L82 79L96 60L112 86V95H48Z"/></g>
      <g className="loader-focus-brackets" fill="none" strokeLinecap="round" strokeLinejoin="round"><path d="M40 45V23H62 M98 23H120V45 M120 81V103H98 M62 103H40V81"/></g>
      <circle className="loader-focus-point" cx="80" cy="63" r="3"/>
    </>}
  </svg>;
}
export function BrandedLoading({variant,label=t.loading}:{variant:LoadingVariant;label?:string}){
  return <div className="loading branded-loading" data-loading-variant={variant} role="status"><BrandedLoader variant={variant}/><span>{label}</span></div>;
}
