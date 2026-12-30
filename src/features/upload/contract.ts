import type { Page, PageRequest, RequestContext } from '../../core/contracts.ts';
export type TransferState = 'awaiting_confirmation' | 'local_queued' | 'paused' | 'transferring' | 'transferred' | 'transfer_failed' | 'blocked' | 'canceled' | 'client_rejected';
export type AcceptanceState = 'not_accepted' | 'acceptance_unknown' | 'staged';
export type SecurityState = 'unknown' | 'not_checked' | 'pending' | 'scanning' | 'validating' | 'passed' | 'blocked' | 'rejected';
export type IngestionState = 'unknown' | 'not_started' | 'queued' | 'running' | 'retry_wait' | 'needs_reconciliation' | 'duplicate' | 'stored' | 'failed' | 'canceled';
export type AIState = 'unknown' | 'disabled' | 'not_started' | 'queued' | 'running' | 'retry_wait' | 'partial' | 'blocked' | 'succeeded' | 'failed' | 'canceled' | 'superseded';
import type { UploadPlan } from '../../core/upload-plans.ts';
export type { UploadPlan } from '../../core/upload-plans.ts';
/** Core publishes after safety checks. Legacy uploads still require job evidence. */
export type UploadReceipt = Readonly<{
  idempotencyKey: string;
  ingestionId?: string;
  /** Server-observed batch, when included in the receipt. */
  batchId?: string | null;
  jobId: string;
  assetId: string;
  revision: number;
  plan: string;
  state: string;
  storageState: string | null;
  originalFilename?: string | null;
  sizeBytes?: number | null;
  exactReused?: boolean;
  resolvedAssetId?: string | null;
  resolvedRevision?: number | null;
  externalTransfer: 'approved' | 'failed' | null;
  /** Receipts from GET /v1/uploads do not include the admission decision. */
  writebackOptOut?: boolean | null;
  writebackReason?: string | null;
}>;
export type UploadIntent = Readonly<{
  idempotencyKey: string;
  /** Immutable confirmation group; the managed backend pins its plan on first admission. */
  batchId?: string;
  file: Blob;
  originalFilename?: string;
  contentType: 'image/png' | 'image/jpeg';
  plan: UploadPlan;
  externalTransferApproved: boolean;
  /** True only to opt out; omission inherits the global policy. */
  writebackOptOut?: boolean;
}>;
export interface UploadAPI {
  /** Direct Core ingestion currently publishes media only, not AI jobs. */
  readonly admission?: 'core-storage-only';
  /** Explicit deployment opt-out only. Receipt and reconciliation reads stay available. */
  admissionDisabled?(): boolean;
  submit(intent: UploadIntent, onProgress: (bytes: { sent: number; total: number | null }) => void, context?: RequestContext): Promise<UploadReceipt>;
  lookupReceipt(key: string, context?: RequestContext): Promise<UploadReceipt | null>;
  listReceipts(query: PageRequest, context?: RequestContext): Promise<Page<UploadReceipt>>;
}
