import type { MutationOutcome, Page, PageRequest, PostRef, RequestContext, Unsubscribe } from '../../core/contracts.ts';
export type JobState = 'pending' | 'queued' | 'running' | 'retry_wait' | 'succeeded' | 'failed' | 'cancel_requested' | 'canceled' | 'superseded';
export type Job = Readonly<{
  id: string;
  post: PostRef | null;
  assetId: string;
  plan: string;
  state: JobState;
  revision: number;
  cursor: string;
  imageStored: boolean | null;
  storageState: string | null;
  securityState: string | null;
  aiState: string | null;
  ingestionState?: string | null;
  previewAvailable?: boolean;
  partial: boolean | null;
  missingEvidence: readonly string[];
  steps: readonly { name: string; state: JobState; attempts: number; errorCode: string | null }[] | null;
}>;
export type JobEvent = Readonly<{ jobId: string; seq: number; kind: 'changed' | 'resync_required' | 'end' }>;
export type JobStreamStatus = 'offline' | 'connecting' | 'connected' | 'resync_required' | 'closed';
export interface JobsAPI {
  listJobs(query: PageRequest & { state?: JobState }, context?: RequestContext): Promise<Page<Job>>;
  getJob(id: string, context?: RequestContext): Promise<Job>;
  requestRetry(id: string, context?: RequestContext): Promise<MutationOutcome<Job>>;
  requestCancel(id: string, context?: RequestContext): Promise<MutationOutcome<Job>>;
}
export interface JobEvents {
  subscribe(scope: { jobId: string; afterCursor: string | null }, onEvent: (event: JobEvent) => void, onStatus: (status: JobStreamStatus) => void): Unsubscribe;
}
