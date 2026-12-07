import type { MutationOutcome, Page, PageRequest, PostRef, RequestContext } from '../../core/contracts.ts';
export type TransferState = 'local_queued' | 'paused' | 'transferring' | 'transferred' | 'transfer_failed' | 'blocked' | 'canceled' | 'client_rejected';
export type AcceptanceState = 'not_accepted' | 'acceptance_unknown' | 'staged';
export type SecurityState = 'not_checked' | 'pending' | 'scanning' | 'validating' | 'passed' | 'blocked' | 'rejected';
export type IngestionState = 'not_started' | 'queued' | 'running' | 'retry_wait' | 'needs_reconciliation' | 'duplicate' | 'stored' | 'failed' | 'canceled';
export type AIState = 'disabled' | 'not_started' | 'queued' | 'running' | 'retry_wait' | 'partial' | 'blocked' | 'succeeded' | 'failed' | 'canceled' | 'superseded';
export type UploadReceipt = Readonly<{
  uploadId: string;
  jobId: string;
  acceptance: AcceptanceState;
  security: SecurityState;
  ingestion: IngestionState;
  ai: AIState;
  post: PostRef | null;
}>;
export type UploadIntent = Readonly<{
  idempotencyKey: string;
  instanceId: string;
  file: Blob;
  fileName: string;
  tags: readonly string[];
  source: string | null;
  analyze: boolean;
}>;
export interface UploadAPI {
  submit(intent: UploadIntent, onProgress: (bytes: {
    sent: number;
    total: number | null;
  }) => void, context?: RequestContext): Promise<UploadReceipt>;
  lookupReceipt(key: string, context?: RequestContext): Promise<UploadReceipt | null>;
  listReceipts(query: PageRequest, context?: RequestContext): Promise<Page<UploadReceipt>>;
  requestRetry(uploadId: string, context?: RequestContext): Promise<MutationOutcome<UploadReceipt>>;
  requestCancel(uploadId: string, context?: RequestContext): Promise<MutationOutcome<UploadReceipt>>;
}
