import { MotionImage } from '../../shared/ui/MotionImage.tsx';
import { useThumbnailSource } from '../../shared/ui/ThumbnailImage.tsx';
import { useEffect,useMemo,useState,type MouseEvent } from 'react';
import { Link } from '../../shared/navigation.tsx';
import type { Job, JobsAPI } from './contract.ts';
import { canRetainJobImage, jobPreviewEligible, matchingJob, matchingJobImage, type JobGroup } from './workspace-model.ts';
import { type ReadAssetViewer, type ViewerImage, type ViewerRatingMode, viewerConcealed } from '../image-viewer/index.ts';
import { Icon } from '../../shared/ui/Icon.tsx';

export type GroupObservation=Readonly<{jobs:ReadonlyMap<string,Job>;image:ViewerImage|null;unavailable:boolean;checking:boolean}>;
type StoredObservation=Readonly<{group:JobGroup;jobs:ReadonlyMap<string,Job>;image:ViewerImage|null;imageJob:Job|null;unavailable:boolean}>;
/** Read only authorized snapshots. Limit concurrency across groups; abort obsolete pages. */
export function useJobGroupObservations(groups:readonly JobGroup[],api:JobsAPI,readImage:ReadAssetViewer|null){
  const [observed,setObserved]=useState<{api:JobsAPI;readImage:ReadAssetViewer|null;values:ReadonlyMap<string,StoredObservation>}|null>(null);
  useEffect(()=>{
    const ctrl=new AbortController();
    let index=0;
    const keys=new Set(groups.map(group=>group.key));
    setObserved(previous=>({api,readImage,values:new Map(previous?.api===api&&previous.readImage===readImage?[...previous.values].filter(([key])=>keys.has(key)):[])}));
    const bounded=async <T,>(read:(signal:AbortSignal)=>Promise<T>):Promise<T|null>=>{
      const child=new AbortController(),abort=()=>child.abort();
      if(ctrl.signal.aborted)return null;
      ctrl.signal.addEventListener('abort',abort,{once:true});
      const timer=setTimeout(abort,10000);
      try {const v=await read(child.signal);return child.signal.aborted?null:v;}
      catch{return null;}finally{clearTimeout(timer);ctrl.signal.removeEventListener('abort',abort);}
    };
    async function worker(){
      while(!ctrl.signal.aborted&&index<groups.length){
        const group=groups[index++]!;
        const jobs=new Map<string,Job>();let image:ViewerImage|null=null,imageJob:Job|null=null,unavailable=false;
        for(const summary of group.jobs){
          if(ctrl.signal.aborted)return;
          const complete=summary.steps!==null&&summary.securityState!==null&&summary.storageState!==null&&summary.imageStored!==null;
          const detail=complete?summary:await bounded(signal=>api.getJob(summary.id,{signal}));
          if(detail&&matchingJob(summary,detail)){
            jobs.set(summary.id,detail);
            if(!image&&readImage&&jobPreviewEligible(detail)){
              const candidate=await bounded(signal=>readImage(detail.assetId,detail.revision,group.key,signal));
              if(candidate&&matchingJobImage(detail,group.key,candidate)){image=candidate;imageJob=detail;}
              else unavailable=true;
            }
          }else unavailable=true;
        }
        if(!ctrl.signal.aborted)setObserved(previous=>{
          const values=new Map(previous?.api===api&&previous.readImage===readImage?previous.values:[]);
          values.set(group.key,{group,jobs,image,imageJob,unavailable});return {api,readImage,values};
        });
      }
    }
    void Promise.all(Array.from({length:Math.min(3,groups.length)},()=>worker()));
    return ()=>ctrl.abort();
  },[groups,api,readImage]);
  return useMemo(()=>{
    const values=new Map<string,GroupObservation>();
    if(!observed||observed.api!==api||observed.readImage!==readImage)return values;
    for(const group of groups){
      const previous=observed.values.get(group.key);
      if(!previous)continue;
      const checking=previous.group!==group;
      const jobs=new Map([...previous.jobs].filter(([id,detail])=>group.jobs.some(summary=>summary.id===id&&matchingJob(summary,detail))));
      const image=previous.image&&previous.imageJob&&canRetainJobImage(group,previous.imageJob,previous.image)?previous.image:null;
      values.set(group.key,{jobs,image,unavailable:previous.unavailable,checking});
    }
    return values;
  },[observed,groups,api,readImage]);
}
type PreviewLink={href:string;key:string;onOpen:(event:MouseEvent<HTMLAnchorElement>)=>void};
export function JobPreview({image,ratingDisplay,blocked=false,pending=false,link=null}:{image:ViewerImage|null;ratingDisplay:ViewerRatingMode;blocked?:boolean;pending?:boolean;link?:PreviewLink|null}){
  const concealed=blocked||!!image&&viewerConcealed(image,ratingDisplay);
  const {src,onError}=useThumbnailSource(concealed?[]:[image?.preview,image?.sample],image,image?.key);
  const usable=!!src;
  const content=src?<MotionImage src={src} alt={image?.title??'已儲存圖片'} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={onError}/>:<><Icon name="image"/><small>{concealed?'已遮蔽':pending?'查證中':'縮圖未取得'}</small></>;
  return <div className="job-image-preview thumbnail-frame" aria-label={concealed?'圖片已遮蔽':usable?'已驗證圖片縮圖':pending?'讀取圖片狀態中':'未確認可讀圖片'}>
    {usable&&link?<Link className="thumbnail-link" href={link.href} data-viewer-key={link.key} aria-label="開啟已驗證圖片" onClick={link.onOpen}>{content}</Link>:content}
  </div>;
}
