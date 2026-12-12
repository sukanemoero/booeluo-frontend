import { storagePlan } from '../../core/upload-plans.ts';
import type { JobOutcome, JobProgress } from '../../core/processing.ts';
import type { PostRef } from '../../core/contracts.ts';
import type { AIState, IngestionState, SecurityState } from './contract.ts';
import type { ProcessingStep, QueueItem } from './queue-model.ts';

/** Narrow projection of the existing authorized Jobs read port. */
export type AcceptedJob = Readonly<{ id: string; assetId: string; plan: string; state: string; cursor: string; post: PostRef | null; storageState: string | null; securityState: string | null; aiState: string | null; ingestionState?: string | null; previewAvailable?: boolean; exactReused?: boolean; resolvedAssetId?: string|null; resolvedRevision?: number|null; steps?: readonly ProcessingStep[] | null; outcome?: JobOutcome | null; progress?: JobProgress | null; missingEvidence?: readonly string[]; writebackOptOut?: boolean | null; writebackReason?: string | null }>;
const securityStates = ['unknown', 'not_checked', 'pending', 'scanning', 'validating', 'passed', 'blocked', 'rejected'] as const;
const ingestionStates = ['unknown', 'not_started', 'queued', 'running', 'retry_wait', 'needs_reconciliation', 'duplicate', 'stored', 'failed', 'canceled'] as const;
const aiStates = ['unknown', 'disabled', 'not_started', 'queued', 'running', 'retry_wait', 'partial', 'blocked', 'succeeded', 'failed', 'canceled', 'superseded'] as const;
function securityState(value: string | null): SecurityState {
  if (value?.startsWith('blocked_')) return 'blocked';
  if (value?.startsWith('rejected_')) return 'rejected';
  return securityStates.includes(value as SecurityState) ? value as SecurityState : 'unknown';
}
function ingestionState(value: string | null): IngestionState { return ingestionStates.includes(value as IngestionState) ? value as IngestionState : 'unknown'; }
function aiState(value: string | null): AIState { if (value === 'pending') return 'queued'; return aiStates.includes(value as AIState) ? value as AIState : 'unknown'; }

/** Shared projection of observed job evidence for both upload and receipt rows. */
export function acceptedJobFields(j: AcceptedJob) {
  return { jobState: j.state, jobCursor: j.cursor, plan: j.plan,
    storageUncertain: j.storageState==='uncertain'||j.storageState==='unresolved',
    security: securityState(j.securityState), ingestion: ingestionState(j.ingestionState ?? j.storageState),
    ai: j.plan === storagePlan ? 'disabled' : aiState(j.aiState), post: j.post,
    exactReused: j.exactReused===true, resolvedAssetId: j.resolvedAssetId??null, resolvedRevision: j.resolvedRevision??null,
    previewAvailable: j.previewAvailable === true, steps: Object.freeze((j.steps ?? []).map((s) => Object.freeze({ ...s }))),
    outcome: j.outcome ?? null, progress: j.progress ?? null, missingEvidence: j.missingEvidence ?? [],
    ...(typeof j.writebackOptOut === 'boolean' ? { writebackOptOut: j.writebackOptOut } : {}), writebackReason: j.writebackReason ?? null,
    followState: 'observed' } satisfies Partial<QueueItem>;
}
