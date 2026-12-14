import { MotionImage } from '../../shared/ui/MotionImage.tsx';
import { useEffect, useState } from 'react';
import type { Job, JobsAPI } from './contract.ts';
import { jobPreviewEligible, matchingJob, matchingJobImage, type JobGroup } from './workspace-model.ts';
import { type ReadAssetViewer, type ViewerImage, type ViewerRatingMode, viewerConcealed } from '../image-viewer/index.ts';
import { Icon } from '../../shared/ui/Icon.tsx';

export type GroupObservation=Readonly<{jobs:ReadonlyMap<string,Job>;image:ViewerImage|null;unavailable:boolean}>;
/** Read only authorized snapshots. Limit concurrency across groups; abort obsolete pages. */
export function useJobGroupObservations(groups:readonly JobGroup[],api:JobsAPI,readImage:ReadAssetViewer|null){
  const [observed,setObserved]=useState<{groups:readonly JobGroup[];values:ReadonlyMap<string,GroupObservation>}|null>(null);
  useEffect(()=>{
    const ctrl=new AbortController();
    let index=0;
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
        const jobs=new Map<string,Job>();let image:ViewerImage|null=null,unavailable=false;
        for(const summary of group.jobs){
          if(ctrl.signal.aborted)return;
          const detail=summary.steps!==null?summary:await bounded(signal=>api.getJob(summary.id,{signal}));
          if(detail&&matchingJob(summary,detail)){
            jobs.set(summary.id,detail);
            if(!image&&readImage&&jobPreviewEligible(detail)){
              const candidate=await bounded(signal=>readImage(detail.assetId,detail.revision,group.key,signal));
              if(candidate&&matchingJobImage(detail,group.key,candidate))image=candidate;
              else unavailable=true;
            }
          }else unavailable=true;
        }
        if(!ctrl.signal.aborted)setObserved(previous=>{
          const values=new Map(previous?.groups===groups?previous.values:[]);
          values.set(group.key,{jobs,image,unavailable});return {groups,values};
        });
      }
    }
    void Promise.all(Array.from({length:Math.min(3,groups.length)},()=>worker()));
    return ()=>ctrl.abort();
  },[groups,api,readImage]);
  return observed?.groups===groups?observed.values:null;
}
export function JobPreview({image,ratingDisplay,blocked=false,pending=false}:{image:ViewerImage|null;ratingDisplay:ViewerRatingMode;blocked?:boolean;pending?:boolean}){
  const [failed,setFailed]=useState<string|null>(null);
  const concealed=blocked||!!image&&viewerConcealed(image,ratingDisplay);
  const src=!concealed?image?.preview??null:null;
  return <div className="job-image-preview" aria-label={concealed?'圖片已遮蔽':pending?'讀取圖片狀態中':src?'已驗證圖片縮圖':'未確認可讀圖片'}>
    {src&&src!==failed?<MotionImage src={src} alt={image?.title??'已儲存圖片'} loading="lazy" decoding="async" onError={()=>setFailed(src)}/>:<><Icon name="image"/><small>{concealed?'已遮蔽':pending?'查證中':'縮圖未取得'}</small></>}
  </div>;
}
