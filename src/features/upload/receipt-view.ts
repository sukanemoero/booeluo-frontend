import { storagePlan } from '../../core/upload-plans.ts';
import type { RequestContext } from '../../core/contracts.ts';
import type { UploadReceipt } from './contract.ts';
import type { QueueItem } from './queue-model.ts';
import { acceptedJobFields, type AcceptedJob } from './accepted-job.ts';

export type UploadDisplayItem = Omit<QueueItem, 'size'> & { readonly size: number | null };
export type ReadReceiptJob = (id: string, context?: RequestContext) => Promise<AcceptedJob & { revision: number }>;

export function receiptDisplay(receipt: UploadReceipt): UploadDisplayItem {
  const name = receipt.originalFilename?.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, 255) || '未記錄原始檔名';
  return {
    id: receipt.idempotencyKey, idempotencyKey: receipt.idempotencyKey, name, size: receipt.sizeBytes ?? null,
    transfer: 'transferred', acceptance: 'staged', security: 'unknown', ingestion: 'unknown',
    ai: receipt.plan === storagePlan ? 'disabled' : 'unknown', reason: null, tags: '', source: '',
    jobId: receipt.jobId, assetId: receipt.assetId, receiptRevision: receipt.revision, plan: receipt.plan, jobState: receipt.state, ...(receipt.batchId?{batchId:receipt.batchId}:{}),
    exactReused: receipt.exactReused === true, resolvedAssetId: receipt.resolvedAssetId ?? null,
    resolvedRevision: receipt.resolvedRevision ?? null, followState: 'pending',
  };
}

export function matchingLocalReceipt(receipt: UploadReceipt, items: readonly QueueItem[]): QueueItem | undefined {
  return items.find(item => item.acceptance === 'staged' && item.idempotencyKey === receipt.idempotencyKey &&
    item.jobId === receipt.jobId && item.assetId === receipt.assetId && (item.receiptRevision===undefined||item.receiptRevision===receipt.revision) && item.plan === receipt.plan && (receipt.batchId==null||item.batchId===receipt.batchId));
}

export function receiptJobDisplay(receipt: UploadReceipt, job: Awaited<ReturnType<ReadReceiptJob>>): UploadDisplayItem | null {
  if (job.id !== receipt.jobId || job.assetId !== receipt.assetId || job.revision !== receipt.revision || job.plan !== receipt.plan) return null;
  return { ...receiptDisplay(receipt), ...acceptedJobFields(job) };
}

export function receiptJobFinished(item: UploadDisplayItem): boolean {
  return item.followState === 'observed' && ['succeeded','failed','canceled','superseded'].includes(item.jobState ?? '');
}

/** One bounded read sweep. Never mutates a job or recreates an upload. */
export async function readReceiptJobs(
  receipts: readonly UploadReceipt[], readJob: ReadReceiptJob, signal: AbortSignal,
  onResult: (receipt: UploadReceipt, item: UploadDisplayItem | null) => void,
): Promise<void> {
  let next = 0;
  async function worker() {
    while (!signal.aborted && next < receipts.length) {
      const receipt = receipts[next++]!;
      const ctrl = new AbortController();
      const abort = () => ctrl.abort();
      signal.addEventListener('abort', abort, { once: true });
      const timer = setTimeout(abort, 10000);
      let item: UploadDisplayItem | null = null;
      try {
        const job = await readJob(receipt.jobId, { signal: ctrl.signal });
        if (!ctrl.signal.aborted) item = receiptJobDisplay(receipt, job);
      } catch { /* Unavailable evidence must not enable previews. */ }
      finally { clearTimeout(timer); signal.removeEventListener('abort', abort); }
      if (!signal.aborted) onResult(receipt, item);
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, receipts.length) }, () => worker()));
}
