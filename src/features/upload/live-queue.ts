import { safeError } from '../../core/errors.ts';
import type { UploadConfig } from './config.ts';
import type { UploadAPI, UploadIntent, UploadReceipt } from './contract.ts';
import { QueueStore, makeQueueItem, queueCapacity } from './queue-model.ts';
import type { FileDescriptor, QueueItem, UploadQueuePort, UploadSelection } from './queue-model.ts';

/** A single app-scoped scheduler. File references live only in memory until accepted or discarded. */
export class LiveUploadQueue implements UploadQueuePort {
  readonly mode = 'live' as const;
  private readonly store = new QueueStore();
  private readonly intents = new Map<string, UploadIntent>();
  private readonly active = new Map<string, AbortController>();
  private readonly reconcile = new Set<string>();
  private readonly api: UploadAPI;
  private readonly config: UploadConfig;
  private sequence = 0;
  private started = false;
  private disposed = false;
  constructor(config: UploadConfig, api: UploadAPI) { this.config = { ...config, maxFileBytes: Math.min(config.maxFileBytes, 16777216) }; this.api = api; }
  getSnapshot = this.store.getSnapshot;
  subscribe = this.store.subscribe;
  add(files: readonly FileDescriptor[], metadata: UploadSelection) {
    const snapshot = this.getSnapshot();
    const capacity = this.disposed ? 0 : queueCapacity(this.config, snapshot.items.length);
    const items = files.slice(0, capacity).map((file): QueueItem => {
      const item = makeQueueItem(file, { ...metadata, tags: '', source: '' }, this.config, 'local-' + ++this.sequence, snapshot.paused);
      if (item.reason) return item;
      if (metadata.analyze && !metadata.externalTransferApproved)
        return Object.freeze({ ...item, transfer: 'client_rejected', reason: 'approval_required' });
      if (!(file instanceof Blob)) return Object.freeze({ ...item, transfer: 'client_rejected', reason: 'file_missing' });
      const contentType = /\.png$/i.test(file.name) ? 'image/png' : 'image/jpeg';
      this.intents.set(item.id, { idempotencyKey: item.idempotencyKey, file, contentType, plan: metadata.analyze ? 'p2-semantic-v3' : 'p1-storage-v2', externalTransferApproved: metadata.analyze && metadata.externalTransferApproved === true });
      return item;
    });
    this.store.publish([...snapshot.items, ...items]);
    return { added: items.length, omitted: files.length - items.length };
  }
  start(): void { if (this.disposed || this.getSnapshot().paused) return; this.started = true; this.pump(); }
  retry(id: string): void {
    const item = this.getSnapshot().items.find((x) => x.id === id);
    if (this.disposed || this.getSnapshot().paused || this.active.has(id) || !this.intents.has(id) || item?.transfer !== 'transfer_failed') return;
    this.reconcile.add(id);
    this.store.patch(id, { transfer: 'local_queued', reason: null, error: '' });
    this.start();
  }
  setPaused(paused: boolean): void {
    this.store.publish(this.getSnapshot().items.map((item) => Object.freeze(paused && item.transfer === 'local_queued' ? { ...item, transfer: 'paused' as const } : !paused && item.transfer === 'paused' ? { ...item, transfer: 'local_queued' as const } : item)), paused);
    if (!paused && this.started) this.pump();
  }
  cancel(id: string): void {
    const item = this.getSnapshot().items.find((x) => x.id === id);
    if (!item || item.acceptance === 'staged') return; // durable cancellation belongs to Jobs
    const current = this.active.get(id);
    if (current) { current.abort(); return; } // result may be ambiguous
    if (item.acceptance === 'acceptance_unknown') return;
    this.intents.delete(id); this.reconcile.delete(id);
    this.store.patch(id, { transfer: 'canceled' });
  }
  remove(id: string): void {
    const item = this.getSnapshot().items.find((x) => x.id === id);
    if (this.active.has(id) || item?.acceptance === 'acceptance_unknown') return;
    this.intents.delete(id); this.reconcile.delete(id);
    this.store.publish(this.getSnapshot().items.filter((x) => x.id !== id));
  }
  clearInactive(): void {
    for (const item of this.getSnapshot().items)
      if (item.transfer === 'canceled' || item.transfer === 'client_rejected') this.remove(item.id);
  }
  dispose(): void {
    this.disposed = true;
    for (const ctrl of this.active.values()) ctrl.abort();
    this.active.clear(); this.intents.clear(); this.reconcile.clear(); this.store.dispose();
  }
  private pump(): void {
    if (this.disposed || !this.started || this.getSnapshot().paused) return;
    for (const item of this.getSnapshot().items) {
      if (this.active.size >= this.config.maxConcurrent) break;
      if (item.transfer !== 'local_queued' || this.active.has(item.id)) continue;
      const intent = this.intents.get(item.id);
      if (!intent) continue;
      const ctrl = new AbortController(); this.active.set(item.id, ctrl);
      this.store.patch(item.id, { transfer: 'transferring', bytesSent: 0, bytesTotal: null });
      void this.run(item.id, intent, ctrl);
    }
  }
  private accepted(id: string, receipt: UploadReceipt): void {
    this.intents.delete(id); this.reconcile.delete(id);
    this.store.patch(id, { transfer: 'transferred', acceptance: 'staged', security: 'unknown', ingestion: 'unknown', ai: receipt.plan === 'p1-storage-v2' ? 'disabled' : 'unknown', jobId: receipt.jobId, externalTransfer: receipt.externalTransfer, reason: null, error: '' });
  }
  private async run(id: string, intent: UploadIntent, ctrl: AbortController): Promise<void> {
    let sent = false;
    try {
      if (this.reconcile.has(id)) {
        const receipt = await this.api.lookupReceipt(intent.idempotencyKey, { signal: ctrl.signal });
        if (receipt) { if (!this.disposed) this.accepted(id, receipt); return; }
        // An explicit retry may replay the same immutable request and key, never a new key.
      }
      if (ctrl.signal.aborted) throw new Error('canceled');
      sent = true;
      const receipt = await this.api.submit(intent, (bytes) => {
        if (!this.disposed && this.active.get(id) === ctrl) this.store.patch(id, { bytesSent: bytes.sent, bytesTotal: bytes.total });
      }, { signal: ctrl.signal });
      if (!this.disposed) this.accepted(id, receipt);
    } catch (error) {
      if (this.disposed) return;
      const failure = safeError(error);
      const wasUnknown = this.getSnapshot().items.find((x) => x.id === id)?.acceptance === 'acceptance_unknown';
      const ambiguous = wasUnknown || failure.code === 'acceptance_unknown' || (sent && (ctrl.signal.aborted || ['unknown','unavailable','timeout','offline'].includes(failure.code)));
      this.store.patch(id, { transfer: 'transfer_failed', acceptance: ambiguous ? 'acceptance_unknown' : 'not_accepted', reason: ambiguous ? 'acceptance_unknown' : 'request_failed', error: failure.message });
    } finally {
      if (this.active.get(id) === ctrl) this.active.delete(id);
      this.pump();
    }
  }
}
