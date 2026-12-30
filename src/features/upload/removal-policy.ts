import type { QueueItem } from './queue-model.ts';

const terminalJobs = new Set(['succeeded', 'failed', 'canceled', 'superseded']);
const settledLocal = new Set(['transfer_failed', 'blocked', 'client_rejected', 'canceled']);

/** Local dismissal is not job cancellation, storage deletion or receipt deletion. */
export function queueRemovalReason(item: QueueItem): string | null {
  if (item.acceptance === 'acceptance_unknown') return '受理結果未知，須先查證收據。';
  if (item.ingestion === 'needs_reconciliation' || item.storageUncertain) return '儲存結果尚待對帳，須保留紀錄。';
  if (item.cancellation && !['confirmed', 'finished', 'rejected'].includes(item.cancellation)) return '取消結果尚未確認，須先查證。';
  if (item.transfer === 'transferring') return '檔案仍在傳輸中，請先取消。';
  if (item.acceptance === 'staged' && item.plan === 'core-direct-ingestion' && !item.jobId &&
      item.ingestionId && item.post?.instanceId === 'core' && item.post.postId === item.assetId &&
      item.security === 'passed' && item.ingestion === 'stored' && item.followState === 'observed') return null;
  if (item.acceptance === 'staged') return item.jobState && terminalJobs.has(item.jobState) ? null : '後端工作尚未確認結束，請先確認工作狀態。';
  if (item.acceptance === 'not_accepted' && (settledLocal.has(item.transfer) || ['awaiting_confirmation', 'local_queued', 'paused'].includes(item.transfer))) return null;
  return '項目狀態尚未確認，暫不能移除。';
}

/** Bulk clear excludes drafts and confirmed work waiting for dispatch. */
export function canClearQueueItem(item: QueueItem): boolean {
  return queueRemovalReason(item) === null && (item.acceptance === 'staged' || settledLocal.has(item.transfer));
}
