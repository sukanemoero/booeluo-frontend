import type { MutationOutcome, Page, PageRequest, PostRef, RequestContext, Unsubscribe } from '../../core/contracts.ts';
export type JobState = 'queued' | 'running' | 'retry_wait' | 'blocked' | 'partial' | 'succeeded' | 'failed' | 'cancel_requested' | 'canceled' | 'superseded';
export type Job = Readonly<{
  id: string;
  post: PostRef | null;
  state: JobState;
  revision: number;
  generation: string;
  cursor: string;
  imageStored: boolean;
  steps: readonly {
    name: string;
    state: JobState;
    attempts: number;
  }[];
}>;
export type JobEvent = Readonly<{
  id: string;
  jobId: string;
  generation: string;
  revision: number;
  kind: 'changed' | 'resync_required';
}>;
export interface JobsAPI {
  listJobs(query: PageRequest & {
    state?: JobState;
  }, context?: RequestContext): Promise<Page<Job>>;
  getJob(id: string, context?: RequestContext): Promise<Job>;
  requestRetry(id: string, context?: RequestContext): Promise<MutationOutcome<Job>>;
  requestCancel(id: string, context?: RequestContext): Promise<MutationOutcome<Job>>;
}
export interface JobEvents {
  subscribe(scope: {
    jobId: string;
    afterCursor: string | null;
  }, onEvent: (event: JobEvent) => void, onStatus: (status: 'offline' | 'connected' | 'resync_required') => void): Unsubscribe;
}
