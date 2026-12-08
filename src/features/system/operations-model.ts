import { array, bool, integer, invalidResponse, record, string, uuid } from '../../infrastructure/http/client.ts';
import { mapUploadPlanCatalog } from './ai-catalog.ts';
import type { UploadPlanCatalog } from '../../core/upload-plans.ts';

/** Public operational projections. Do not retain provider configuration or arbitrary upstream fields. */
export const usageWindows = ['1h', '24h', '7d', '30d'] as const;
export type UsageWindow = typeof usageWindows[number];
const identifier = (v: unknown): string | null => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:/@+ -]{0,159}$/.test(v) && !v.includes('://') ? v : null;
const code = (v: unknown): string | null => typeof v === 'string' && /^[a-z0-9_-]{1,80}$/i.test(v) ? v : null;
const count = (v: unknown): number | null => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null;
const decimal = (v: unknown): string | null => typeof v === 'string' && /^-?\d{1,30}(?:\.\d{1,24})?$/.test(v) ? v : null;
const stamp = (v: unknown): string | null => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|[+-]\d\d:\d\d)$/.test(v) ? v : null;
const text = (v: unknown): string | null => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').slice(0, 512) : null;
const optionalBool = (v: unknown): boolean | null => typeof v === 'boolean' ? v : null;
function counts(v: unknown): readonly { key: string; count: number }[] {
  if (v == null) return [];
  return Object.entries(record(v)).flatMap(([key, raw]) => {
    const n = count(raw);
    return code(key) && n !== null ? [{key, count:n}] : [];
  });
}
export type Usage = Readonly<{requests:number|null;succeeded:number|null;failed:number|null;unknown:number|null;notSent:number|null;actual:string|null;estimated:string|null;unknownCost:number|null;free:number|null}>;
function usage(v: unknown): Usage {
  const r = record(v);
  return {requests:count(r.requests),succeeded:count(r.succeeded),failed:count(r.failed),unknown:count(r.unknown),notSent:count(r.not_sent),actual:decimal(r.actual_usd),estimated:decimal(r.estimated_usd),unknownCost:count(r.unknown_cost_requests),free:count(r.free_model_requests)};
}
export function mapProviderUsage(raw: unknown, window: UsageWindow) {
  const r = record(raw);
  if (r.window !== window) return invalidResponse();
  return {window,generatedAt:stamp(r.generated_at),enabled:optionalBool(r.providers_enabled),totals:usage(r.totals),unprofiled:r.unprofiled_usage == null ? null : usage(r.unprofiled_usage),profiles:array(r.profiles).map(v=>{
    const p=record(v); const id=identifier(p.id); if (!id) return invalidResponse();
    return {id,capability:code(p.capability),model:identifier(p.model),version:identifier(p.version),usage:usage(p.usage)};
  })};
}
export type ProviderUsage = ReturnType<typeof mapProviderUsage>;
export function mapAIOverview(raw:unknown) {
  const r=record(raw);
  const plans:UploadPlanCatalog=mapUploadPlanCatalog(r);
  const search=r.search==null?null:record(r.search);
  return {generatedAt:stamp(r.generated_at),plans,capabilities:array(r.capabilities).map(v=>{
    const c=record(v);return {name:code(c.capability),configured:bool(c.configured),ready:bool(c.ready),profile:identifier(c.profile_id),model:identifier(c.model),connection:identifier(c.connection),blockedCode:code(c.blocked_code)};
  }),search:search?{textQuery:optionalBool(search.text_query),space:identifier(search.space_id),profile:identifier(search.query_profile_id),rerank:identifier(search.rerank_profile_id)}:null,
  // An absent legacy budget field is unknown, not a zero balance.
  budgets:r.budget==null?null:array(r.budget).map(v=>{const b=record(v);return {account:identifier(b.account),available:optionalBool(b.available),cap:decimal(b.cap_usd),settled:decimal(b.settled_usd),reserved:decimal(b.reserved_usd),unresolved:decimal(b.unresolved_usd),remaining:decimal(b.remaining_usd),attempts:count(b.attempts),maxAttempts:count(b.max_attempts),openReservations:count(b.open_reservations),unknownReservations:count(b.unknown_reservations)};})};
}
export type AIOverview=ReturnType<typeof mapAIOverview>;
export function mapVectorCatalog(raw:unknown) {
  const r=record(raw);
  return {spaces:array(r.spaces).map(v=>{const s=record(v);return {id:identifier(s.id),dimension:count(s.dimension),metric:code(s.metric),members:array(s.members).map(v=>{const m=record(v);return {profile:identifier(m.profile_id),role:code(m.role),scopes:array(m.input_scopes).map(code).filter((x):x is string=>x!==null)};})};}),rerankProfiles:array(r.rerank_profiles??[]).map(v=>identifier(record(v).id)).filter((x):x is string=>x!==null)};
}
export type VectorCatalog=ReturnType<typeof mapVectorCatalog>;
export function mapStorageOverview(raw:unknown) {
  const r=record(raw), i=record(r.integrity),s=record(r.staging),a=record(r.artifacts),fs=a.filesystem==null?null:record(a.filesystem);
  return {generatedAt:stamp(r.generated_at),integrity:{states:counts(i.by_status),quarantined:count(i.quarantined),orphaned:count(i.orphaned),deletionIntents:count(i.open_deletion_intents),lastScanAt:stamp(i.last_scan_at)},staging:{enabled:optionalBool(s.enabled),quota:count(s.quota_bytes),used:count(s.used_bytes),reserved:count(s.reserved_bytes),retainedInputs:count(s.retained_inputs),retainedBytes:count(s.retained_bytes)},artifacts:{total:count(a.total_bytes),filesystem:fs?{total:count(fs.total_bytes),free:count(fs.free_bytes)}:null,profiles:array(a.by_profile??[]).map(v=>{const p=record(v);return {profile:identifier(p.profile),count:count(p.count),bytes:count(p.bytes)};})},storageStates:counts(r.storage_states)};
}
export type StorageOverview=ReturnType<typeof mapStorageOverview>;
export function mapWorkerOverview(raw:unknown) {
  const r=record(raw);
  return {workers:array(r.workers).map(v=>{const w=record(v);return {id:uuid(w.instance_id),role:code(w.role),status:code(w.status),stale:optionalBool(w.stale),lastSeen:stamp(w.last_seen_at),active:count(w.active_steps),oldestStarted:stamp(w.oldest_started_at),leaseExpires:stamp(w.lease_expires_at),checks:array(w.checks??[]).map(v=>{const c=record(v);return {name:code(c.name),status:code(c.status),code:code(c.code),required:optionalBool(c.required),duration:count(c.duration_ms)};})};}),unattributed:r.unattributed_leases==null?null:array(r.unattributed_leases).length};
}
export type WorkerOverview=ReturnType<typeof mapWorkerOverview>;
export function mapWritebackSettings(raw:unknown) {
  const r=record(raw),revision=integer(r.revision);if(revision<1)return invalidResponse();
  return {enabled:bool(r.enabled),revision,updatedAt:stamp(r.updated_at)};
}
export function mapWritebackStatus(raw:unknown) {
  const r=record(raw);
  const capability=r.capability==null?null:record(r.capability);
  const policy=r.policy==null?null:record(r.policy);
  return {...mapWritebackSettings(r),effective:code(r.effective_state),blockedReason:identifier(r.blocked_reason),guard:capability?{version:count(capability.guard_version),verified:optionalBool(capability.verified),checkedAt:stamp(capability.checked_at)}:null,policyVersion:identifier(policy?.version),sendingAllowed:bool(r.sending_allowed),requiresVerifiedCAS:bool(r.requires_verified_cas),mode:code(r.mode),production:optionalBool(r.production),requests:counts(r.requests_by_state),proposals:counts(r.proposals_by_state),openIncidents:count(r.open_incidents),suppressions:count(r.suppressions),appliedOrigins:count(r.applied_origins)};
}
export type WritebackStatus=ReturnType<typeof mapWritebackStatus>;
export const proposalStates=['proposed','approved','sending','ambiguous','applied','rejected','superseded','stale','failed','blocked'] as const;
export type ProposalState=typeof proposalStates[number];
export function mapProposal(raw:unknown) {
  const p=record(raw);const state=string(p.state);if(!proposalStates.some(x=>x===state))return invalidResponse();
  const revision=integer(p.asset_revision),generation=integer(p.asset_generation),postId=integer(p.post_id),expectedChange=p.expected_change==null?null:integer(p.expected_change);
  if(revision<1||generation<0||postId<1||(expectedChange!==null&&expectedChange<0))return invalidResponse();
  return {id:uuid(p.id),assetId:uuid(p.asset_id),revision,generation,postId,instance:identifier(p.booru_instance),snapshotId:p.snapshot_id?uuid(p.snapshot_id):null,domain:code(p.domain),op:code(p.op),tag:text(p.tag),state,policy:identifier(p.policy_version),expectedChange,expectedTags:array(p.expected_tags??[]).map(text).filter((x):x is string=>x!==null),attempt:count(p.attempt),error:code(p.error_code),updatedAt:stamp(p.updated_at),createdAt:stamp(p.created_at)};
}
export type Proposal=ReturnType<typeof mapProposal>;
export function mapProposalPage(raw:unknown) {const r=record(raw);return {items:array(r.items).map(mapProposal),nextAfter:r.next_after?uuid(r.next_after):null};}
export function mapIncident(raw:unknown) {
  const i=record(raw);const postId=integer(i.post_id);if(postId<1||!['open','resolved'].includes(string(i.state)))return invalidResponse();
  return {id:uuid(i.id),postId,instance:identifier(i.booru_instance),kind:code(i.kind),state:string(i.state),tags:array(i.tags??[]).map(text).filter((x):x is string=>x!==null),createdAt:stamp(i.created_at),resolvedAt:stamp(i.resolved_at)};
}
export type Incident=ReturnType<typeof mapIncident>;
