import { array,bool,integer,invalidResponse,record,string,uuid } from '../../infrastructure/http/client.ts';
import { mapProposal } from './operations-model.ts';
const nonnegative=(v:unknown)=>{const n=integer(v);return n>=0?n:invalidResponse();};
const code=(v:unknown)=>{const s=string(v);return /^[a-z0-9_:-]{1,80}$/i.test(s)?s:invalidResponse();};
const opt=(v:unknown)=>v==null||v===''?null:string(v);
const counts=(v:unknown)=>Object.entries(record(v??{})).map(([k,n])=>({key:code(k),count:nonnegative(n)}));
export function mapLifecycle(raw:unknown) {
  const r=record(raw);
  return {counts:counts(r.by_status),quarantined:nonnegative(r.quarantined),openIntents:nonnegative(r.open_intents),scans:array(r.recent_scans??[]).map(v=>{const s=record(v);return {id:uuid(s.id),state:code(s.state),checked:nonnegative(s.checked),transitions:nonnegative(s.transitions),startedAt:string(s.started_at),finishedAt:opt(s.finished_at),error:s.error_code?code(s.error_code):null};})};
}
export function mapAssetLifecycle(raw:unknown) {
  const r=record(raw),a=record(r.asset),intent=r.deletion_intent==null?null:record(r.deletion_intent);
  return {id:uuid(a.asset_id),revision:nonnegative(a.revision),generation:nonnegative(a.generation),lifecycle:code(a.lifecycle),status:code(a.status),candidateStatus:a.candidate_status?code(a.candidate_status):null,candidateCount:nonnegative(a.candidate_count),quarantined:bool(a.quarantined),lastVerifiedAt:opt(a.last_verified_at),openIntent:intent?{id:uuid(intent.id),createdAt:string(intent.created_at),reason:string(intent.reason)}:null,
    observations:array(a.observations??[]).map(v=>{const o=record(v);return {kind:code(o.kind),scanId:uuid(o.scan_id),observedAt:string(o.observed_at)};}),
    events:array(a.events??[]).map(v=>{const e=record(v);return {from:opt(e.from_status),to:code(e.to_status),reason:string(e.reason),createdAt:string(e.created_at)};})};
}
export function mapScan(raw:unknown) {
  const r=record(raw),state=string(r.state);if(!['completed','aborted_health_gate','aborted_mass_change','failed'].includes(state))return invalidResponse();
  return {id:uuid(r.scan_id),state,batches:nonnegative(r.batches),checked:nonnegative(r.checked),transitions:nonnegative(r.transitions),deletions:nonnegative(r.deletions),wrapped:bool(r.wrapped)};
}
export function mapWritebackPlan(raw:unknown) {
  const r=record(raw);
  return {mode:code(r.mode),persisted:bool(r.persisted),proposals:array(r.proposals??[]).map(mapProposal),
    planned:array(r.planned??[]).map(v=>{const p=record(v);return {domain:code(p.domain),op:code(p.op),tag:string(p.tag),autoApprove:bool(p.auto_approve)};}),
    skipped:array(r.skipped??[]).map(v=>{const p=record(v);return {domain:code(p.domain),tag:string(p.tag),reason:code(p.reason)};})};
}
export function mapWritebackRun(raw:unknown) {
  const r=record(raw);return {posts:nonnegative(r.posts),attempts:nonnegative(r.attempts),outcomes:counts(r.outcomes),stale:nonnegative(r.stale),blocked:nonnegative(r.blocked),superseded:nonnegative(r.superseded),incidents:nonnegative(r.incidents)};
}
export function mapWritebackReconcile(raw:unknown) {
  const r=record(raw);return {attempts:nonnegative(r.attempts),settled:nonnegative(r.settled),unreachable:nonnegative(r.unreachable),postsChecked:nonnegative(r.posts_checked),externalRemovals:nonnegative(r.external_removals),incidents:nonnegative(r.incidents)};
}
export type LifecycleOverview=ReturnType<typeof mapLifecycle>;
export type AssetLifecycle=ReturnType<typeof mapAssetLifecycle>;
export type ScanReport=ReturnType<typeof mapScan>;
export type WritebackPlan=ReturnType<typeof mapWritebackPlan>;
export type WritebackRun=ReturnType<typeof mapWritebackRun>;
export type WritebackReconcile=ReturnType<typeof mapWritebackReconcile>;
