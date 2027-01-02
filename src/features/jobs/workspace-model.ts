import type { Job } from './contract.ts';
import type { ViewerImage } from '../image-viewer/index.ts';

export type JobGroup = Readonly<{key:string;assetId:string;revision:number;jobs:readonly Job[]}>;
/** Groups only the current server page; preserves order and distinct content revisions. */
export function groupJobs(jobs:readonly Job[]):JobGroup[]{
  const groups=new Map<string,{key:string;assetId:string;revision:number;jobs:Job[]}>();
  for(const job of jobs){
    const key=job.assetId+':'+job.revision;
    let group=groups.get(key);
    if(!group){group={key,assetId:job.assetId,revision:job.revision,jobs:[]};groups.set(key,group);}
    group.jobs.push(job);
  }
  return [...groups.values()];
}
export function matchingJob(summary:Job,detail:Job):boolean {
  return detail.id===summary.id&&detail.assetId===summary.assetId&&detail.revision===summary.revision&&detail.plan===summary.plan&&Number(detail.cursor)>=Number(summary.cursor);
}
export function jobPreviewEligible(job:Job):boolean {
  return job.securityState==='passed'&&job.storageState==='stored'&&job.imageStored===true;
}
export function matchingJobImage(job:Pick<Job,'assetId'|'revision'>,key:string,image:ViewerImage):boolean {
  return image.key===key&&image.asset?.assetId===job.assetId&&image.asset.contentRevision===String(job.revision);
}
export function jobDate(value:string|null|undefined):string {
  return value&&Number.isFinite(Date.parse(value))?new Date(value).toLocaleString('zh-TW',{hour12:false}):'未提供';
}
/** Wall time between server timestamps; not model execution time or estimated ETA. */
export function jobWallTime(job:Pick<Job,'createdAt'|'finishedAt'>):string|null {
  if(!job.createdAt||!job.finishedAt)return null;
  const ms=Date.parse(job.finishedAt)-Date.parse(job.createdAt);
  if(!Number.isFinite(ms)||ms<0)return null;
  return ms<1000?ms+' ms':(ms/1000).toFixed(1)+' s';
}

/** Preserve media only for the same asset/revision and a still eligible
 * source job. An explicit failure or unknown newer security snapshot
 * invalidates the old observation; same-cursor summaries may omit fields. */
export function canRetainJobImage(group:JobGroup,source:Job,image:ViewerImage):boolean {
  if(!matchingJobImage(group,group.key,image)||!jobPreviewEligible(source))return false;
  return group.jobs.some(summary=>summary.id===source.id&&summary.assetId===source.assetId&&summary.revision===source.revision&&summary.plan===source.plan&&
    (jobPreviewEligible(summary)||(matchingJob(summary,source)&&
      (summary.securityState===null||summary.securityState==='passed')&&
      (summary.storageState===null||summary.storageState==='stored')&&summary.imageStored!==false)));
}
