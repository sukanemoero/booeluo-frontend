import type { QueueSnapshot } from './queue-model.ts';
import { canClearQueueItem } from './removal-policy.ts';

/** A full document reload must not discard an unsent or retryable file,
 * unresolved receipt, cancellation or storage outcome. Only terminal,
 * durably accepted rows or explicitly canceled/rejected rows are safe.
 */
export function reconnectQueueBlock(snapshot: QueueSnapshot): string | null {
  if (snapshot.items.some(item => !canClearQueueItem(item) || (item.acceptance !== 'staged' && item.transfer !== 'canceled' && item.transfer !== 'client_rejected'))) {
    return '目前分頁仍有待送出、可重試、未完成或待對帳的上傳項目。請先完成／取消並確認收據與工作狀態，再套用連線。';
  }
  return null;
}
