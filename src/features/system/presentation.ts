import type { ServiceHealth } from './contract.ts';
export function needsAttention(state:ServiceHealth['state']):boolean { return state==='degraded'||state==='offline'||state==='unknown'; }
/** These are counts of service summaries, not server or replica counts. */
export function serviceCounts(services:readonly ServiceHealth[]){
  return {online:services.filter(s=>s.state==='online').length,degraded:services.filter(s=>s.state==='degraded').length,offline:services.filter(s=>s.state==='offline').length,unknown:services.filter(s=>s.state==='unknown').length,disabled:services.filter(s=>s.state==='disabled').length};
}
export function workerNeedsAttention(worker:{status:string|null;stale:boolean|null}){return worker.status!=='ready'||worker.stale!==false;}
