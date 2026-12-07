import type { Unsubscribe } from '../../core/contracts.ts';
import type { UploadConfig } from './config.ts';
import type { AcceptanceState, AIState, IngestionState, SecurityState, TransferState } from './contract.ts';
export type FileDescriptor = Readonly<{
  name: string;
  size: number;
  type: string;
  lastModified: number;
}>;
export type QueueItem = Readonly<{
  id: string;
  idempotencyKey: string;
  name: string;
  size: number;
  transfer: TransferState;
  acceptance: AcceptanceState;
  security: SecurityState;
  ingestion: IngestionState;
  ai: AIState;
  reason: 'offline' | 'extension' | 'size' | 'empty' | 'metadata' | null;
  tags: string;
  source: string;
}>;
export type QueueSnapshot = Readonly<{
  items: readonly QueueItem[];
  paused: boolean;
}>;
/** Metadata-only local queue. No File/Blob retention, decoding, storage, timers, or transfer. */
export class UploadQueue {
  private value: QueueSnapshot = Object.freeze({ items: [], paused: false });
  private listeners = new Set<() => void>();
  private readonly config: UploadConfig;
  private sequence = 0;
  private disposed = false;
  constructor(config: UploadConfig) { this.config = config; }
  getSnapshot = (): QueueSnapshot => this.value;
  subscribe = (listener: () => void): Unsubscribe => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private publish(items: readonly QueueItem[], paused = this.value.paused): void {
    if (this.disposed)
      return;
    this.value = Object.freeze({ items: Object.freeze(items), paused });
    for (const listener of this.listeners)
      listener();
  }
  add(files: readonly FileDescriptor[], metadata: {
    tags: string;
    source: string;
    analyze: boolean;
  }): {
    added: number;
    omitted: number;
  } {
    if (this.disposed || !this.config.enabled)
      return { added: 0, omitted: files.length };
    const capacity = Math.max(0, Math.min(this.config.maxFilesPerBatch, this.config.maxQueueItems - this.value.items.length));
    const accepted = files.slice(0, capacity).map((file): QueueItem => {
      const safeName = file.name.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, 160) || 'unnamed';
      const extension = /\.[^.]+$/.exec(file.name)?.[0]?.toLowerCase() ?? '';
      const reason = !Number.isSafeInteger(file.size) || file.size < 0 ? 'metadata' : file.size === 0 ? 'empty' : file.size > this.config.maxFileBytes ? 'size' : !this.config.allowedExtensions.includes(extension) ? 'extension' : null;
      const id = `local-${++this.sequence}`;
      return Object.freeze({ id, idempotencyKey: crypto.randomUUID(), name: safeName, size: Number.isSafeInteger(file.size) && file.size >= 0 ? file.size : 0, transfer: reason ? 'client_rejected' : this.value.paused ? 'paused' : 'local_queued', acceptance: 'not_accepted', security: 'not_checked', ingestion: 'not_started', ai: metadata.analyze ? 'not_started' : 'disabled', reason, tags: metadata.tags.slice(0, 500), source: metadata.source.slice(0, 1000) });
    });
    this.publish([...this.value.items, ...accepted]);
    return { added: accepted.length, omitted: files.length - accepted.length };
  }
  /** Offline is explicit. No fake upload/scan progress and no implied server receipt. */
  start(): void {
    if (this.value.paused)
      return;
    this.publish(this.value.items.map((item) => item.transfer === 'local_queued' || item.transfer === 'blocked' ? Object.freeze({ ...item, transfer: 'blocked' as const, reason: 'offline' as const }) : item));
  }
  retry(id: string): void {
    if (this.value.paused)
      return;
    this.publish(this.value.items.map((item) => item.id === id && item.transfer === 'blocked' ? Object.freeze({ ...item, reason: 'offline' as const }) : item));
  }
  setPaused(paused: boolean): void {
    this.publish(this.value.items.map((item) => paused && item.transfer === 'local_queued' ? Object.freeze({ ...item, transfer: 'paused' as const }) : !paused && item.transfer === 'paused' ? Object.freeze({ ...item, transfer: 'local_queued' as const }) : item), paused);
  }
  cancel(id: string): void {
    this.publish(this.value.items.map((item) => item.id === id && !['client_rejected', 'canceled'].includes(item.transfer) ? Object.freeze({ ...item, transfer: 'canceled' as const }) : item));
  }
  remove(id: string): void { this.publish(this.value.items.filter((item) => item.id !== id)); }
  clearInactive(): void { this.publish(this.value.items.filter((item) => !['client_rejected', 'canceled'].includes(item.transfer))); }
  dispose(): void { this.publish([]); this.disposed = true; this.listeners.clear(); }
}
