import type { Job, JobEvent, JobState, JobStep } from './contract.ts';

export const jobStates = ['pending','queued','running','retry_wait','succeeded','failed','cancel_requested','canceled','superseded'] as const satisfies readonly JobState[];
const names: Record<JobState,string> = {pending:'等待安排',queued:'排隊中',running:'執行中',retry_wait:'等待重試',succeeded:'成功',failed:'失敗',cancel_requested:'取消確認中',canceled:'已取消',superseded:'已取代'};
export function jobLabel(state: JobState): string { return names[state] ?? state; }
export function jobTone(state: JobState): 'good'|'warning'|'neutral' { return state==='succeeded'?'good':state==='failed'||state==='retry_wait'?'warning':'neutral'; }
export function canRetry(job:Job) { return job.state==='failed'&&!['uncertain','unresolved'].includes(job.storageState??''); }
export function canCancel(job:Job) { return ['pending','queued','running','retry_wait'].includes(job.state); }
export function stepActive(step:JobStep, activeIds:readonly string[]|null|undefined):boolean {
  return activeIds!=null ? step.id!==null&&activeIds.includes(step.id) : ['running','cancel_requested'].includes(step.state);
}
export type StepGroup = 'attention'|'active'|'waiting'|'finished';
export const stepGroups = ['attention','active','waiting','finished'] as const satisfies readonly StepGroup[];
export type StepNode = { key:string; step:JobStep; children:StepNode[]; linkIssue:string|null; group:StepGroup; count:number };
function ownGroup(s:JobStep,activeIds:readonly string[]|null|undefined):StepGroup {
  if(s.state==='failed'||s.state==='retry_wait'||s.blockedReason||s.errorCode)return 'attention';
  if(stepActive(s,activeIds)||s.state==='running'||s.state==='cancel_requested')return 'active';
  return s.state==='pending'||s.state==='queued'?'waiting':'finished';
}
/** Only recorded fan-out parent references are linked. Neither order nor nesting
 * is a dependency graph. Ambiguous, missing, cyclic or too-deep parents remain
 * visible as separate roots; no step is discarded. */
export function buildStepForest(steps:readonly JobStep[],activeIds?:readonly string[]|null):StepNode[] {
  const counts=new Map<string,number>();
  for(const step of steps)if(step.id!==null)counts.set(step.id,(counts.get(step.id)??0)+1);
  const nodes=steps.map((step,i):StepNode=>({key:step.id!==null&&counts.get(step.id)===1?`id:${step.id}`:`row:${i}`,step,children:[],linkIssue:null,group:ownGroup(step,activeIds),count:1}));
  const byId=new Map<string,StepNode>();
  for(const node of nodes)if(node.step.id!==null&&counts.get(node.step.id)===1)byId.set(node.step.id,node);
  const roots:StepNode[]=[];
  for(const node of nodes){
    const parentId=node.step.parentStepId;
    if(node.step.id!==null&&counts.get(node.step.id)!>1)node.linkIssue='重複 Step ID；未建立有歧義的關聯';
    if(parentId===null){roots.push(node);continue;}
    const parent=byId.get(parentId);
    const seen=new Set<StepNode>([node]);
    let cursor=parent,depth=0;
    while(cursor){
      if(seen.has(cursor)){node.linkIssue='循環父節點關聯；獨立顯示';break;}
      if(++depth>24){node.linkIssue='父節點層級超出顯示上限；獨立顯示';break;}
      seen.add(cursor);cursor=cursor.step.parentStepId===null?undefined:byId.get(cursor.step.parentStepId);
    }
    if(!parent)node.linkIssue='父節點未取得或有歧義；獨立顯示';
    if(node.linkIssue||!parent)roots.push(node);else parent.children.push(node);
  }
  function aggregate(node:StepNode){
    if(node.linkIssue)node.group='attention';
    for(const child of node.children){aggregate(child);node.count+=child.count;if(stepGroups.indexOf(child.group)<stepGroups.indexOf(node.group))node.group=child.group;}
  }
  for(const root of roots)aggregate(root);
  return roots;
}
export type ObservedJobEvent=Readonly<{seq:number;kind:JobEvent['kind'];receivedAt:string}>;
export const eventLimit=40;
/** Retain invalidation metadata only. No raw SSE frame, query or provider data. */
export function appendJobEvent(previous:readonly ObservedJobEvent[],jobId:string,event:JobEvent,receivedAt:string):readonly ObservedJobEvent[] {
  if(event.jobId!==jobId||!Number.isSafeInteger(event.seq)||event.seq<0)return previous;
  return [...previous,{seq:event.seq,kind:event.kind,receivedAt}].slice(-eventLimit);
}
