import { AppError, safeError } from '../../core/errors.ts';
import { isUploadPlan, planSelectable, storagePlan, usesAI, type UploadPlanCatalog } from '../../core/upload-plans.ts';
import type { JobOutcome, JobProgress } from '../../core/processing.ts';
import type { PostRef, RequestContext } from '../../core/contracts.ts';
import type { UploadConfig } from './config.ts';
import type { UploadAPI, UploadIntent, UploadReceipt, AIState, IngestionState, SecurityState } from './contract.ts';
import { QueueStore, makeQueueItem, queueCapacity } from './queue-model.ts';
import type { FileDescriptor, QueueItem, UploadQueuePort, UploadSelection, ProcessingStep, ConfirmationResult } from './queue-model.ts';

/** Narrow projection of the existing authorized Jobs read port. */
export type AcceptedJob = Readonly<{ id: string; assetId: string; plan: string; state: string; cursor: string; post: PostRef | null; storageState: string | null; securityState: string | null; aiState: string | null; ingestionState?: string | null; previewAvailable?: boolean; steps?: readonly ProcessingStep[] | null; outcome?: JobOutcome | null; progress?: JobProgress | null; missingEvidence?: readonly string[]; writebackOptOut?: boolean | null; writebackReason?: string | null }>;
type ReadJob = (id: string, context?: RequestContext) => Promise<AcceptedJob>;
const finished = new Set(['succeeded', 'failed', 'canceled', 'superseded']);
const securityStates = ['unknown', 'not_checked', 'pending', 'scanning', 'validating', 'passed', 'blocked', 'rejected'] as const;
const ingestionStates = ['unknown', 'not_started', 'queued', 'running', 'retry_wait', 'needs_reconciliation', 'duplicate', 'stored', 'failed', 'canceled'] as const;
const aiStates = ['unknown', 'disabled', 'not_started', 'queued', 'running', 'retry_wait', 'partial', 'blocked', 'succeeded', 'failed', 'canceled', 'superseded'] as const;
function securityState(value: string | null): SecurityState {
  if (value?.startsWith('blocked_')) return 'blocked';
  if (value?.startsWith('rejected_')) return 'rejected';
  return securityStates.includes(value as SecurityState) ? value as SecurityState : 'unknown';
}
function ingestionState(value: string | null): IngestionState { return ingestionStates.includes(value as IngestionState) ? value as IngestionState : 'unknown'; }
function aiState(value: string | null): AIState { if (value === 'pending') return 'queued'; return aiStates.includes(value as AIState) ? value as AIState : 'unknown'; }

/** A single app-scoped scheduler. File references live only in memory until accepted or discarded. */
export class LiveUploadQueue implements UploadQueuePort {
  readonly mode = 'live' as const;
  private readonly store = new QueueStore();
  private readonly drafts = new Map<string, Readonly<{ file: Blob; contentType: UploadIntent['contentType'] }>>();
  private readonly intents = new Map<string, UploadIntent>();
  private readonly active = new Map<string, AbortController>();
  private readonly reconcile = new Set<string>();
  private readonly api: UploadAPI;
  private readonly config: UploadConfig;
  private readonly readJob: ReadJob | undefined;
  private readonly polling = new Map<string, AbortController>();
  private pollTimer: ReturnType<typeof setTimeout> | undefined;
  private pollCursor = 0;
  private sequence = 0;
  private started = false;
  private disposed = false;
  constructor(config: UploadConfig, api: UploadAPI, readJob?: ReadJob) { this.config = { ...config, maxFileBytes: Math.min(config.maxFileBytes, 16777216) }; this.api = api; this.readJob = readJob; }
  getSnapshot = this.store.getSnapshot;
  subscribe = this.store.subscribe;
  add(files: readonly FileDescriptor[], metadata: UploadSelection) {
    const snapshot = this.getSnapshot();
    const capacity = this.disposed ? 0 : queueCapacity(this.config, snapshot.items.length);
    const items = files.slice(0, capacity).map((file): QueueItem => {
      const item = makeQueueItem(file, { ...metadata, analyze: false, plan: undefined, tags: '', source: '' }, this.config, 'local-' + ++this.sequence, snapshot.paused);
      if (item.reason) return item;
      if (!(file instanceof Blob)) return Object.freeze({ ...item, transfer: 'client_rejected', reason: 'file_missing' });
      const contentType = /\.png$/i.test(file.name) ? 'image/png' : 'image/jpeg';
      this.drafts.set(item.id, Object.freeze({ file, contentType }));
      return Object.freeze({ ...item, transfer: 'awaiting_confirmation', ai: 'not_started' });
    });
    this.store.publish([...snapshot.items, ...items]);
    return { added: items.length, omitted: files.length - items.length };
  }
  confirm(ids: readonly string[], metadata: UploadSelection, catalog: UploadPlanCatalog | null, analysisEnabled: boolean): ConfirmationResult {
    const snapshot = this.getSnapshot();
    const drafts = snapshot.items.filter(item => item.transfer === 'awaiting_confirmation');
    const selected = new Set(ids);
    if (this.disposed || !drafts.length || selected.size !== ids.length || drafts.length !== selected.size ||
        drafts.some(item => !selected.has(item.id) || !this.drafts.has(item.id))) return { confirmed: 0, reason: 'selection_changed' };
    const plan = metadata.plan ?? (metadata.analyze ? null : storagePlan);
    if (!isUploadPlan(plan) || !planSelectable(catalog, plan, analysisEnabled)) return { confirmed: 0, reason: 'plan_required' };
    if (usesAI(plan) && metadata.externalTransferApproved !== true) return { confirmed: 0, reason: 'approval_required' };
    const writebackOptOut = usesAI(plan) && metadata.writebackOptOut === true;
    for (const item of drafts) {
      const draft = this.drafts.get(item.id)!;
      this.intents.set(item.id, Object.freeze({ ...draft, idempotencyKey: item.idempotencyKey, plan,
        externalTransferApproved: usesAI(plan) && metadata.externalTransferApproved === true, writebackOptOut }));
      this.drafts.delete(item.id);
    }
    this.store.publish(snapshot.items.map(item => selected.has(item.id)
      ? Object.freeze({ ...item, transfer: snapshot.paused ? 'paused' as const : 'local_queued' as const,
          plan, writebackOptOut, ai: usesAI(plan) ? 'not_started' as const : 'disabled' as const })
      : item));
    this.start();
    return { confirmed: drafts.length, reason: null };
  }
  /** Dispatches confirmed intents only; never promotes a draft. */
  start(): void { if (this.disposed) return; this.started = true; this.pump(); }
  retry(id: string): void {
    const item = this.getSnapshot().items.find((x) => x.id === id);
    if (this.disposed || this.getSnapshot().paused || this.active.has(id) || !this.intents.has(id) || item?.transfer !== 'transfer_failed') return;
    this.reconcile.add(id);
    this.store.patch(id, { transfer: 'local_queued', reason: null, error: '', bytesSent: 0, bytesTotal: null });
    this.start();
  }
  setPaused(paused: boolean): void {
    this.store.publish(this.getSnapshot().items.map((item) => Object.freeze(paused && item.transfer === 'local_queued' ? { ...item, transfer: 'paused' as const } : !paused && item.transfer === 'paused' ? { ...item, transfer: 'local_queued' as const } : item)), paused);
    if (!paused && this.started) this.pump();
  }
  cancel(id: string): void {
    const item = this.getSnapshot().items.find((x) => x.id === id);
    if (!item || item.acceptance === 'staged') return;
    const current = this.active.get(id);
    if (current) { current.abort(); return; }
    if (item.acceptance === 'acceptance_unknown') return;
    this.drafts.delete(id); this.intents.delete(id); this.reconcile.delete(id);
    this.store.patch(id, { transfer: 'canceled' });
  }
  remove(id: string): void {
    const item = this.getSnapshot().items.find((x) => x.id === id);
    if (this.active.has(id) || item?.acceptance === 'acceptance_unknown') return;
    this.drafts.delete(id); this.intents.delete(id); this.reconcile.delete(id);
    this.polling.get(id)?.abort(); this.polling.delete(id);
    this.store.publish(this.getSnapshot().items.filter((x) => x.id !== id));
  }
  clearInactive(): void {
    for (const item of this.getSnapshot().items)
      if (item.transfer === 'canceled' || item.transfer === 'client_rejected' || (item.jobState && finished.has(item.jobState))) this.remove(item.id);
  }
  dispose(): void {
    this.disposed = true;
    if (this.pollTimer !== undefined) clearTimeout(this.pollTimer);
    for (const ctrl of this.active.values()) ctrl.abort();
    for (const ctrl of this.polling.values()) ctrl.abort();
    this.active.clear(); this.polling.clear(); this.drafts.clear(); this.intents.clear(); this.reconcile.clear(); this.store.dispose();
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
    this.store.patch(id, { transfer: 'transferred', acceptance: 'staged', security: 'unknown', ingestion: 'unknown', ai: receipt.plan === storagePlan ? 'disabled' : 'unknown', plan: receipt.plan, ...(typeof receipt.writebackOptOut === 'boolean' ? { writebackOptOut: receipt.writebackOptOut } : {}), writebackReason: receipt.writebackReason ?? null, jobId: receipt.jobId, assetId: receipt.assetId, externalTransfer: receipt.externalTransfer, reason: null, error: '', followState: 'pending' });
    this.schedulePoll(0);
  }
  /** Read snapshots only, with bounded concurrency; no re-upload or AI retry. */
  private schedulePoll(delay = 1500): void {
    if (!this.readJob || this.disposed || this.pollTimer !== undefined) return;
    if (!this.getSnapshot().items.some((i) => i.jobId && (!i.jobState || !finished.has(i.jobState)))) return;
    this.pollTimer = setTimeout(() => { this.pollTimer = undefined; this.poll(); }, delay);
  }
  private poll(): void {
    if (!this.readJob || this.disposed) return;
    const candidates = this.getSnapshot().items.filter((i) => i.jobId && (!i.jobState || !finished.has(i.jobState)));
    if (!candidates.length) return;
    const start = this.pollCursor % candidates.length;
    for (let offset = 0; offset < candidates.length && this.polling.size < 3; offset++) {
      const item = candidates[(start + offset) % candidates.length];
      if (!item?.jobId || this.polling.has(item.id)) continue;
      this.pollCursor = start + offset + 1;
      const ctrl = new AbortController(); this.polling.set(item.id, ctrl);
      void this.refresh(item, ctrl, this.readJob);
    }
    this.schedulePoll();
  }
  private async refresh(item: QueueItem, ctrl: AbortController, read: ReadJob): Promise<void> {
    const timer = setTimeout(() => ctrl.abort(), 10000);
    try {
      const j = await read(item.jobId!, { signal: ctrl.signal });
      if (this.disposed || ctrl.signal.aborted || this.polling.get(item.id) !== ctrl || j.id !== item.jobId || j.assetId !== item.assetId) return;
      const prior = this.getSnapshot().items.find((i) => i.id === item.id);
      if (!prior || (prior.jobCursor !== undefined && Number(j.cursor) < Number(prior.jobCursor))) return;
      this.store.patch(item.id, { jobState: j.state, jobCursor: j.cursor, plan: j.plan,
        security: securityState(j.securityState), ingestion: ingestionState(j.ingestionState ?? j.storageState), ai: j.plan === storagePlan ? 'disabled' : aiState(j.aiState), post: j.post,
        previewAvailable: j.previewAvailable === true, steps: Object.freeze((j.steps ?? []).map((s) => Object.freeze({ ...s }))),
        outcome: j.outcome ?? null, progress: j.progress ?? null, missingEvidence: j.missingEvidence ?? [],
        ...(typeof j.writebackOptOut === 'boolean' ? { writebackOptOut: j.writebackOptOut } : {}), writebackReason: j.writebackReason ?? null,
        followState: 'observed' });
    } catch {
      if (!this.disposed && this.polling.get(item.id) === ctrl) this.store.patch(item.id, { followState: 'unavailable' });
    } finally {
      clearTimeout(timer);
      if (this.polling.get(item.id) === ctrl) this.polling.delete(item.id);
      this.schedulePoll();
    }
  }
  private async run(id: string, intent: UploadIntent, ctrl: AbortController): Promise<void> {
    let sent = false;
    try {
      if (this.reconcile.has(id)) {
        const receipt = await this.api.lookupReceipt(intent.idempotencyKey, { signal: ctrl.signal });
        if (receipt) {
          if (receipt.plan !== intent.plan) throw new AppError('acceptance_unknown', '原受理方案與請求不符，請在收據及任務頁確認；不會重送。');
          if (!this.disposed) this.accepted(id, receipt); return;
        }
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
