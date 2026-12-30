import type { PostRef, Unsubscribe } from '../../core/contracts.ts';
import { createUuidV4 } from '../../core/uuid.ts';
import { usesAI, type UploadPlan, type UploadPlanCatalog } from '../../core/upload-plans.ts';
import type { JobProgress, JobOutcome, StepExecution } from '../../core/processing.ts';
import type { UploadConfig } from './config.ts';
import type { AcceptanceState, AIState, IngestionState, SecurityState, TransferState } from './contract.ts';
export type FileDescriptor = Readonly<{ name: string; size: number; type: string; lastModified: number }>;
export type ProcessingStep = Readonly<{ id?: string | null; name: string; state: string; attempts?: number; execution?: StepExecution | null; errorCode?: string | null; blockedReason?: string | null; capacityDeferrals?: number | null; retryBudgetUsed?: number | null }>;
export type QueueItem = Readonly<{
  id: string; idempotencyKey: string; name: string; size: number;
  transfer: TransferState; acceptance: AcceptanceState; security: SecurityState; ingestion: IngestionState; ai: AIState;
  reason: 'offline' | 'extension' | 'size' | 'empty' | 'metadata' | 'approval_required' | 'plan_required' | 'file_missing' | 'request_failed' | 'acceptance_unknown' | null;
  cancellation?: 'receipt_pending' | 'receipt_unknown' | 'job_waiting' | 'job_sending' | 'job_pending' | 'job_unknown' | 'job_blocked' | 'confirmed' | 'finished' | 'rejected';
  cancellationMessage?: string;
  ingestionId?: string;
  jobId?: string; assetId?: string; jobState?: string; jobCursor?: string; post?: PostRef | null; previewAvailable?: boolean; steps?: readonly ProcessingStep[]; followState?: 'pending' | 'observed' | 'unavailable';
  batchId?: string; receiptRevision?: number; plan?: string; writebackOptOut?: boolean; writebackReason?: string | null;
  storageUncertain?: boolean;
  exactReused?: boolean; resolvedAssetId?: string|null; resolvedRevision?: number|null;
  outcome?: JobOutcome | null; progress?: JobProgress | null; missingEvidence?: readonly string[];
  bytesSent?: number; bytesTotal?: number | null; externalTransfer?: 'approved' | 'failed' | null; error?: string;
  tags: string; source: string;
}>;
export type QueueSnapshot = Readonly<{ items: readonly QueueItem[]; paused: boolean }>;
export type UploadSelection = Readonly<{ tags: string; source: string; analyze: boolean; plan?: UploadPlan; externalTransferApproved?: boolean; writebackOptOut?: boolean }>;
export type ConfirmationResult = Readonly<{ confirmed: number; reason: 'approval_required' | 'plan_required' | 'selection_changed' | null }>;
export interface UploadQueuePort {
  readonly mode: 'offline' | 'live'; getSnapshot(): QueueSnapshot; subscribe(listener: () => void): Unsubscribe;
  add(files: readonly FileDescriptor[], metadata: UploadSelection): { added: number; omitted: number };
  /** Live mode only: bind the exact current draft set to one immutable submission. */
  confirm?(ids: readonly string[], metadata: UploadSelection, catalog: UploadPlanCatalog | null, analysisEnabled: boolean): ConfirmationResult;
  cancellationReason?(id: string): string | null;
  cancelMany?(ids: readonly string[]): void;
  recheckCancellation?(id: string): void;
  start(): void; retry(id: string): void; setPaused(paused: boolean): void; cancel(id: string): void; remove(id: string): void; clearInactive(): void; dispose(): void;
}
/** Pure local validation; never confuses an extension check with server security. */
export function makeQueueItem(file: FileDescriptor, metadata: UploadSelection, config: UploadConfig, id: string, paused: boolean): QueueItem {
  const name = file.name.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, 160) || 'unnamed';
  const extension = /\.[^.]+$/.exec(file.name)?.[0]?.toLowerCase() ?? '';
  const reason = !Number.isSafeInteger(file.size) || file.size < 0 ? 'metadata' : file.size === 0 ? 'empty' : file.size > config.maxFileBytes ? 'size' : !config.allowedExtensions.includes(extension) ? 'extension' : null;
  return Object.freeze({ id, idempotencyKey: createUuidV4(), name, size: Number.isSafeInteger(file.size) && file.size >= 0 ? file.size : 0,
    transfer: reason ? 'client_rejected' : paused ? 'paused' : 'local_queued', acceptance: 'not_accepted', security: 'not_checked', ingestion: 'not_started', ai: (metadata.plan ? usesAI(metadata.plan) : metadata.analyze) ? 'not_started' : 'disabled', reason, tags: metadata.tags.slice(0, 500), source: metadata.source.slice(0, 1000) });
}
export function queueCapacity(config: UploadConfig, current: number): number { return config.enabled ? Math.max(0, Math.min(config.maxFilesPerBatch, config.maxQueueItems - current)) : 0; }
export class QueueStore {
  private value: QueueSnapshot = Object.freeze({ items: Object.freeze([]), paused: false });
  private listeners = new Set<() => void>(); private closed = false;
  getSnapshot = (): QueueSnapshot => this.value;
  subscribe = (listener: () => void): Unsubscribe => { if (this.closed) return () => {}; this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  publish(items: readonly QueueItem[], paused = this.value.paused): void { if (this.closed) return; this.value = Object.freeze({ items: Object.freeze([...items]), paused }); for (const listener of this.listeners) listener(); }
  patch(id: string, values: Partial<QueueItem>): void { this.publish(this.value.items.map((item) => item.id === id ? Object.freeze({ ...item, ...values }) : item)); }
  dispose(): void { this.publish([]); this.closed = true; this.listeners.clear(); }
}
