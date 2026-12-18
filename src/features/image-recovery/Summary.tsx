import { useCallback,useEffect,useMemo } from 'react';
import { Link } from '../../shared/navigation.tsx';
import { Icon,type IconName } from '../../shared/ui/Icon.tsx';
import { useRefreshingRequest } from '../../shared/use-request.ts';
import { useRecovery } from './context.tsx';
import { processingHref,processingLabels,summarizeProcessing,type SummaryKind } from './model.ts';
import './panel.css';

const icons:Record<SummaryKind,IconName>={unknown:'help',unprocessed:'clock',running:'refresh',complete:'check',partial:'alert',failed:'close',stopped:'alert'};
export function useProcessingSummary(assetId:string|null,revision:number|null,visible=true){
  const {api,enabled}=useRecovery();
  const request=useRefreshingRequest(useCallback((signal:AbortSignal)=>visible&&enabled&&api&&assetId&&revision!==null?api.processing(assetId,{signal}):Promise.resolve(null),[api,enabled,assetId,revision,visible]));
  const current=visible&&request.phase==='success'&&request.data?.assetId===assetId&&request.data.revision===revision?request.data:null;
  useEffect(()=>{
    if(!current?.busy||request.checking)return;
    const timer=window.setTimeout(request.refresh,6000);
    return ()=>window.clearTimeout(timer);
  },[current,request.checking,request.refresh]);
  const kind=!visible?'unknown':!assetId?'unprocessed':summarizeProcessing(current,assetId,revision);
  const href=visible&&enabled&&assetId&&revision!==null&&Number.isSafeInteger(revision)&&revision>0?processingHref(assetId,revision):null;
  return useMemo(()=>({kind,label:processingLabels[kind],checking:request.checking,href}),[kind,request.checking,href]);
}
export type ProcessingSummary=ReturnType<typeof useProcessingSummary>;
export function ProcessingIndicator({summary,iconOnly=false,onOpen}:{summary:ProcessingSummary;iconOnly?:boolean;onOpen?:(href:string)=>void}){
  const content=<><Icon name={icons[summary.kind]}/>{!iconOnly&&<><span>{summary.label}</span>{summary.href&&<Icon name="chevron" className="processing-chevron"/>}</>}</>;
  const className='processing-indicator'+(iconOnly?' processing-icon-only':'');
  return summary.href?<Link href={summary.href} className={className} data-state={summary.kind} title={summary.label+(summary.checking?' · 更新中':'')+' · 查看 Processing'} aria-label={summary.label+'，查看 Processing'} onClick={e=>{
    if(!onOpen||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
    e.preventDefault();onOpen(summary.href!);
  }}>{content}</Link>:<span className={className} data-state={summary.kind} title={summary.label} aria-label={summary.label}>{content}</span>;
}
