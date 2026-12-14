import type { JobProgress } from './processing.ts';
const states=[
  {key:'succeeded',label:'成功'},{key:'failed',label:'失敗'},{key:'running',label:'執行中'},
  {key:'retry_wait',label:'等待重試'},{key:'queued',label:'排隊中'},{key:'pending',label:'等待安排'},
  {key:'cancel_requested',label:'取消確認中'},{key:'canceled',label:'已取消'},{key:'superseded',label:'已取代'},
] as const;
type Segment={key:string;label:string;count:number};
const nonnegative=(n:number)=>Number.isSafeInteger(n)&&n>=0;
export function jobProgressModel(progress:JobProgress|null){
  if(!progress||!nonnegative(progress.known)||!nonnegative(progress.completed)||progress.completed>progress.known)return null;
  const {known,completed,expansionFinal,stateCounts}=progress;
  let segments:Segment[]=[];
  let categorized=false;
  if(stateCounts&&Object.values(stateCounts).every(nonnegative)){
    const entries=states.map(s=>({...s,count:stateCounts[s.key]??0}));
    const total=entries.reduce((n,s)=>n+s.count,0);
    const terminal=entries.filter(s=>['succeeded','failed','canceled','superseded'].includes(s.key)).reduce((n,s)=>n+s.count,0);
    if(total===known&&terminal===completed&&Object.values(stateCounts).reduce((a,b)=>a+b,0)===known){categorized=true;segments=entries.filter(s=>s.count>0);}
  }
  if(!categorized)segments=[{key:'terminal',label:'已終止（分類未確認）',count:completed},{key:'unknown',label:'尚未終止（分類未確認）',count:known-completed}].filter(s=>s.count>0);
  return {known,completed,expansionFinal,categorized,segments};
}
