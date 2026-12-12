import type { UploadConfig } from './config.ts';
import { QueueStore, makeQueueItem, queueCapacity } from './queue-model.ts';
import { canClearQueueItem, queueRemovalReason } from './removal-policy.ts';
import type { FileDescriptor, QueueItem, UploadQueuePort, UploadSelection } from './queue-model.ts';
export type { FileDescriptor, QueueItem, QueueSnapshot, UploadQueuePort, UploadSelection } from './queue-model.ts';
/** Offline-only implementation. Retains only primitive local metadata. */
export class UploadQueue implements UploadQueuePort {
  readonly mode = 'offline' as const;
  private readonly store = new QueueStore();
  private sequence = 0;
  private disposed = false;
  private readonly config: UploadConfig;
  constructor(config: UploadConfig) { this.config = config; }
  getSnapshot = this.store.getSnapshot;
  subscribe = this.store.subscribe;
  private change(update: (item: QueueItem) => QueueItem, paused = this.getSnapshot().paused) {
    this.store.publish(this.getSnapshot().items.map((item) => Object.freeze(update(item))), paused);
  }
  add(files: readonly FileDescriptor[], metadata: UploadSelection) {
    const snapshot = this.getSnapshot();
    const capacity = this.disposed ? 0 : queueCapacity(this.config, snapshot.items.length);
    const items = files.slice(0, capacity).map((file) => makeQueueItem(file, metadata, this.config, 'local-' + ++this.sequence, snapshot.paused));
    this.store.publish([...snapshot.items, ...items]);
    return { added: items.length, omitted: files.length - items.length };
  }
  start(): void {
    if (!this.getSnapshot().paused) this.change((item) => item.transfer === 'local_queued' || item.transfer === 'blocked' ? { ...item, transfer: 'blocked', reason: 'offline' } : item);
  }
  retry(id: string): void { if (!this.getSnapshot().paused) this.change((item) => item.id === id && item.transfer === 'blocked' ? { ...item, reason: 'offline' } : item); }
  setPaused(paused: boolean): void { this.change((item) => paused && item.transfer === 'local_queued' ? { ...item, transfer: 'paused' } : !paused && item.transfer === 'paused' ? { ...item, transfer: 'local_queued' } : item, paused); }
  cancel(id: string): void { this.change((item) => item.id === id && !['client_rejected', 'canceled'].includes(item.transfer) ? { ...item, transfer: 'canceled' } : item); }
  cancellationReason(id: string): string | null { const item = this.getSnapshot().items.find(x=>x.id===id); return !item || ['client_rejected','canceled'].includes(item.transfer) ? '項目已結束或不存在。' : null; }
  cancelMany(ids: readonly string[]): void { for (const id of new Set(ids)) if (this.cancellationReason(id) === null) this.cancel(id); }
  remove(id: string): void { this.store.publish(this.getSnapshot().items.filter((item) => item.id !== id || queueRemovalReason(item)!==null)); }
  clearInactive(): void { this.store.publish(this.getSnapshot().items.filter((item) => !canClearQueueItem(item))); }
  dispose(): void { this.disposed = true; this.store.dispose(); }
}
