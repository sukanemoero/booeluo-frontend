import type { JobOutcome, JobProgress, StepExecution } from '../../core/processing.ts';
import type { MutationOutcome, Page, PageRequest, PostRef, RequestContext, Unsubscribe } from '../../core/contracts.ts';
export type JobState = 'pending' | 'queued' | 'running' | 'retry_wait' | 'succeeded' | 'failed' | 'cancel_requested' | 'canceled' | 'superseded';
export type JobStep = Readonly<{
  id: string | null;
  name: string;
  state: JobState;
  attempts: number;
  startedAt?: string | null;
  finishedAt?: string | null;
  dueAt?: string | null;
  dispatchGeneration: number | null;
  capacityDeferrals: number | null;
  retryBudgetUsed: number | null;
  blockedSince: string | null;
  profileId: string | null;
  optional: boolean | null;
  parentStepId: string | null;
  branchKey: string | null;
  blockedReason: string | null;
  errorCode: string | null;
  errorClass: string | null;
  execution: StepExecution | null;
}>;
export type JobBranch = Readonly<{ stepId: string; step: string; outcome: 'not_selected' | 'empty' | 'expanded'; childCount: number; childrenOptional: boolean }>;
export type JobFailure = Readonly<{
  id: number; stepId: string; code: string; failureClass: string; category: string; source: string | null;
  retryable: boolean; attempt: number; occurredAt: string | null; nextAction: string; nextRetryAt: string | null; traceId: string | null;
}>;
export type FailurePage = Readonly<{ items: readonly JobFailure[]; nextAfter: number | null }>;
export type Job = Readonly<{
  id: string;
  post: PostRef | null;
  assetId: string;
  plan: string;
  /** Optional wire evidence; never inferred from the current active release. */
  configurationRevision?: number | null;
  state: JobState;
  revision: number;
  cursor: string;
  /** Wire timestamps; absent in older deployments. */
  createdAt?: string | null;
  updatedAt?: string | null;
  finishedAt?: string | null;
  cancelRequestedAt?: string | null;
  imageStored: boolean | null;
  storageState: string | null;
  securityState: string | null;
  aiState: string | null;
  ingestionState?: string | null;
  previewAvailable?: boolean;
  exactReused?: boolean;
  resolvedAssetId?: string | null;
  resolvedRevision?: number | null;
  partial: boolean | null;
  missingEvidence: readonly string[];
  steps: readonly JobStep[] | null;
  outcome: JobOutcome | null;
  progress: JobProgress | null;
  branches: readonly JobBranch[] | null;
  aiCapabilities: Readonly<Record<string, string>> | null;
  diagnosticsStatus: 'available' | 'unavailable' | 'not_supported' | null;
  failureHistoryAvailable: boolean;
  writebackOptOut: boolean | null;
  writebackReason: string | null;
}>;
export type JobEvent = Readonly<{ jobId: string; seq: number; kind: 'changed' | 'resync_required' | 'end' }>;
export type JobStreamStatus = 'offline' | 'connecting' | 'connected' | 'resync_required' | 'closed';
export type ExecutionSnapshotReceipt = Readonly<{
  jobId: string;
  persisted: boolean;
  coreResourceId?: number;
  coreRevisionId?: number;
  snapshotId?: string;
  grantJti?: string;
  persistedAt?: string;
  credentialRefs?: readonly string[];
}>;
export interface JobsAPI {
  listJobs(query: PageRequest & { state?: JobState; assetId?: string; revision?: number }, context?: RequestContext): Promise<Page<Job>>;
  getJob(id: string, context?: RequestContext): Promise<Job>;
  listFailures(id: string, query: { after?: number; limit: number }, context?: RequestContext): Promise<FailurePage>;
  requestRetry(id: string, context?: RequestContext): Promise<MutationOutcome<Job>>;
  requestCancel(id: string, context?: RequestContext): Promise<MutationOutcome<Job>>;
  getExecutionSnapshot?(id: string, context?: RequestContext): Promise<ExecutionSnapshotReceipt>;
  redeemExecutionSnapshot?(
    id: string,
    input: { coreResourceId: number; coreRevisionId: number; subjectToken?: string },
    context?: RequestContext,
  ): Promise<ExecutionSnapshotReceipt>;
}
export interface JobEvents {
  subscribe(scope: { jobId: string; afterCursor: string | null }, onEvent: (event: JobEvent) => void, onStatus: (status: JobStreamStatus) => void): Unsubscribe;
}
