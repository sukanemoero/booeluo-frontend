import { array, bool, integer, invalidResponse, record, string, uuid } from '../../infrastructure/http/client.ts';
import type { JobOutcome, JobProgress, ProviderAttempt, StepExecution } from '../../core/processing.ts';
import type { FailurePage, Job, JobBranch, JobState, JobStep } from './contract.ts';
const states: readonly JobState[] = ['pending', 'queued', 'running', 'retry_wait', 'succeeded', 'failed', 'cancel_requested', 'canceled', 'superseded'];
const outcomes: readonly JobOutcome[] = ['in_progress', 'succeeded', 'partial', 'failed', 'canceled', 'superseded'];
export function jobState(value: unknown): JobState {
  if (typeof value !== 'string' || !states.includes(value as JobState)) return invalidResponse();
  return value as JobState;
}
export function terminalJob(state: JobState): boolean { return ['succeeded', 'failed', 'canceled', 'superseded'].includes(state); }
function nonnegative(value: unknown): number {
  const n = integer(value); if (n < 0) return invalidResponse(); return n;
}
const code = (value: unknown): string | null => typeof value === 'string' && /^[a-z0-9][a-z0-9_:-]{0,79}$/i.test(value) ? value : null;
const requiredCode = (value: unknown): string => code(value) ?? invalidResponse();
// The upstream exposes safe labels, not endpoints, credentials, or paths.
const label = (value: unknown): string | null => typeof value === 'string' && /^[a-z0-9._:/@+ -]{1,160}$/i.test(value) && !value.includes('://') && !value.startsWith('/') && !value.includes('..') ? value : null;
const timestamp = (value: unknown): string | null => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.+-]+Z?$/.test(value) && Number.isFinite(Date.parse(value)) ? value : null;
const maybeBoolean = (value: unknown): boolean | null => typeof value === 'boolean' ? value : null;
function optional<T>(value: unknown, map: (v: unknown) => T): T | null {
  if (value == null) return null;
  try { return map(value); } catch { return null; }
}
function mapProvider(value: unknown): ProviderAttempt {
  const p = record(value);
  const r = p.requested_routing == null ? {} : record(p.requested_routing);
  const status = typeof p.http_status === 'number' && Number.isInteger(p.http_status) && p.http_status >= 100 && p.http_status <= 599 ? p.http_status : null;
  return {
    id: uuid(p.id), capability: code(p.capability), requestClass: code(p.request_class), connection: label(p.connection), model: label(p.model), state: code(p.state),
    httpStatus: status, durationMs: optional(p.duration_ms, nonnegative), errorCode: code(p.error_code), failureClass: code(p.failure_class),
    costStatus: code(p.cost_status), settlement: code(p.settlement), createdAt: timestamp(p.created_at), finishedAt: timestamp(p.finished_at),
    routing: { only: (optional(r.only, array) ?? []).slice(0, 4).map(label).filter((v): v is string => v !== null), requireParameters: maybeBoolean(r.require_parameters), dataCollection: r.data_collection === 'deny' ? 'deny' : null, zdr: maybeBoolean(r.zdr), allowFallbacks: maybeBoolean(r.allow_fallbacks) },
  };
}
function mapExecution(value: unknown, attempt: number, cursor: number): StepExecution | null {
  const e = record(value);
  if (attempt < 1 || e.attempt !== attempt) return null;
  const phase = code(e.phase);
  const phaseEventSeq = optional(e.phase_event_seq, nonnegative);
  if (phaseEventSeq !== null && phaseEventSeq > cursor) return null;
  const progress = (phase === 'batch_prepare' || phase === 'batch_validate') ? optional(e.progress, (raw) => {
    const u = record(raw); const total = nonnegative(u.total); const completed = nonnegative(u.completed);
    if (u.unit !== 'items' || total < 1 || total > 64 || completed > total) return invalidResponse();
    return { unit: 'items' as const, completed, total };
  }) : null;
  return { attempt, phase, phaseEventSeq, phaseObservedAt: timestamp(e.phase_observed_at), firstCheckpointAt: timestamp(e.first_checkpoint_at), workerRole: code(e.worker_role), progress, provider: optional(e.provider, mapProvider), providerRequestCount: nonnegative(e.provider_request_count) };
}
export function mapStep(value: unknown, cursor: number): JobStep {
  const s = record(value);
  const attempts = nonnegative(s.attempt);
  const error = optional(s.error, record);
  return {
    id: s.id == null ? null : uuid(s.id), name: string(s.name), state: jobState(s.state), attempts,
    ...(Object.hasOwn(s,'started_at')?{startedAt:timestamp(s.started_at)}:{}),
    ...(Object.hasOwn(s,'finished_at')?{finishedAt:timestamp(s.finished_at)}:{}),
    ...(Object.hasOwn(s,'due_at')?{dueAt:timestamp(s.due_at)}:{}),
    dispatchGeneration: optional(s.dispatch_generation, nonnegative), capacityDeferrals: optional(s.capacity_deferrals, nonnegative), retryBudgetUsed: optional(s.retry_budget_used, nonnegative), blockedSince: timestamp(optional(s.blocked, record)?.since), profileId: label(s.profile_id), optional: maybeBoolean(s.optional),
    parentStepId: optional(s.parent_step_id, uuid), branchKey: label(s.branch_key), blockedReason: code(optional(s.blocked, record)?.reason),
    errorCode: code(error?.code), errorClass: code(error?.class), execution: optional(s.execution, (v) => mapExecution(v, attempts, cursor)),
  };
}
function mapProgress(value: unknown): JobProgress {
  const p = record(value); const completed = nonnegative(p.completed), known = nonnegative(p.known);
  if (completed > known) return invalidResponse();
  const stateCounts = optional(p.state_counts, (v) => Object.fromEntries(Object.entries(record(v)).map(([key, count]) => [requiredCode(key), nonnegative(count)])));
  const activeStepIds = optional(p.active_step_ids, (v) => array(v).map(uuid));
  return { completed, known, expansionFinal: bool(p.expansion_final), stateCounts, activeStepIds };
}
function mapBranch(value: unknown): JobBranch {
  const b = record(value);
  if (b.outcome !== 'not_selected' && b.outcome !== 'empty' && b.outcome !== 'expanded') return invalidResponse();
  return { stepId: uuid(b.step_id), step: requiredCode(b.step), outcome: b.outcome, childCount: nonnegative(b.child_count), childrenOptional: bool(b.children_optional) };
}
export function mapRuntime(v: Record<string, unknown>, dimensions: Record<string, unknown> | null): Pick<Job, 'outcome' | 'progress' | 'branches' | 'aiCapabilities' | 'diagnosticsStatus' | 'failureHistoryAvailable' | 'writebackOptOut' | 'writebackReason'> {
  const outcome = typeof v.outcome === 'string' && outcomes.includes(v.outcome as JobOutcome) ? v.outcome as JobOutcome : null;
  const diagnosticsStatus = v.diagnostics_status === 'available' || v.diagnostics_status === 'unavailable' || v.diagnostics_status === 'not_supported' ? v.diagnostics_status : null;
  return {
    outcome, progress: optional(v.progress, mapProgress), branches: optional(v.branches, (raw) => array(raw).map(mapBranch)), diagnosticsStatus,
    aiCapabilities: optional(dimensions?.ai_capabilities, (raw) => Object.fromEntries(Object.entries(record(raw)).map(([key, status]) => [requiredCode(key), requiredCode(status)]))),
    failureHistoryAvailable: optional(v.failures, record) !== null,
    writebackOptOut: maybeBoolean(v.writeback_opt_out), writebackReason: code(v.writeback_reason),
  };
}
export function mapFailurePage(value: unknown): FailurePage {
  const v = record(value);
  return { items: array(v.items).map((raw) => {
    const f = record(raw);
    // Stable typed diagnostic fields only; no raw upstream failure text.
    return { id: nonnegative(f.id), stepId: uuid(f.step_id), code: requiredCode(f.code), failureClass: requiredCode(f.class), category: requiredCode(f.category), source: code(f.source), retryable: bool(f.retryable), attempt: nonnegative(f.attempt), occurredAt: timestamp(f.occurred_at), nextAction: requiredCode(f.next_action), nextRetryAt: timestamp(f.next_retry_at), traceId: optional(f.trace_id, uuid) };
  }), nextAfter: v.next_after == null ? null : nonnegative(v.next_after) };
}
