import { AppError, safeError } from '../../core/errors.ts';
import { isUploadPlan, planSelectable, storagePlan, usesAI, type UploadPlanCatalog } from '../../core/upload-plans.ts';
import type { JobOutcome, JobProgress } from '../../core/processing.ts';
import type { MutationOutcome, PostRef, RequestContext } from '../../core/contracts.ts';
import type { UploadConfig } from './config.ts';
import type { UploadAPI, UploadIntent, UploadReceipt, AIState, IngestionState, SecurityState } from './contract.ts';
import { QueueStore, makeQueueItem, queueCapacity } from './queue-model.ts';
import type { FileDescriptor, QueueItem, UploadQueuePort, UploadSelection, ProcessingStep, ConfirmationResult } from './queue-model.ts';

/** Narrow projection of the existing authorized Jobs read port. */
export type AcceptedJob = Readonly<{ id: string; assetId: string; plan: string; state: string; cursor: string; post: PostRef | null; storageState: string | null; securityState: string | null; aiState: string | null; ingestionState?: string | null; previewAvailable?: boolean; exactReused?: boolean; resolvedAssetId?: string|null; resolvedRevision?: number|null; steps?: readonly ProcessingStep[] | null; outcome?: JobOutcome | null; progress?: JobProgress | null; missingEvidence?: readonly string[]; writebackOptOut?: boolean | null; writebackReason?: string | null }>;
type ReadJob = (id: string, context?: RequestContext) => Promise<AcceptedJob>;
type CancelJob = (id: string, context?: RequestContext) => Promise<MutationOutcome<AcceptedJob>>;
type JobCancellation = Readonly<{ available: () => boolean; request: CancelJob }>;
const cancelable = new Set(['pending', 'queued', 'running', 'retry_wait']);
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
  private readonly drafts = new Map<string, Readonly<{ file: Blob; originalFilename: string; contentType: UploadIntent['contentType'] }>>();
  private readonly intents = new Map<string, UploadIntent>();
  private readonly active = new Map<string, AbortController>();
  private readonly reconcile = new Set<string>();
  private readonly cancellationWork = new Map<string, AbortController>();
  private readonly cancellationQueue = new Set<string>();
  private readonly jobCancellation: JobCancellation | undefined;
  private readonly api: UploadAPI;
  private readonly config: UploadConfig;
  private readonly readJob: ReadJob | undefined;
  private readonly polling = new Map<string, AbortController>();
  private pollTimer: ReturnType<typeof setTimeout> | undefined;
  private pollCursor = 0;
  private sequence = 0;
  private started = false;
  private disposed = false;
  constructor(config: UploadConfig, api: UploadAPI, readJob?: ReadJob, jobCancellation?: JobCancellation) { this.config = { ...config, maxFileBytes: Math.min(config.maxFileBytes, 16777216) }; this.api = api; this.readJob = readJob; this.jobCancellation = jobCancellation; }
  getSnapshot = this.store.getSnapshot;
  subscribe = this.store.subscribe;
  add(files: readonly FileDescriptor[], _metadata: UploadSelection) {
    const snapshot = this.getSnapshot();
    const capacity = this.disposed ? 0 : queueCapacity(this.config, snapshot.items.length);
    const items = files.slice(0, capacity).map((file): QueueItem => {
      const item = makeQueueItem(file, { analyze: false, tags: '', source: '' }, this.config, 'local-' + ++this.sequence, snapshot.paused);
      if (item.reason) return item;
      if (!(file instanceof Blob)) return Object.freeze({ ...item, transfer: 'client_rejected', reason: 'file_missing' });
      const contentType = /\.png$/i.test(file.name) ? 'image/png' : 'image/jpeg';
      this.drafts.set(item.id, Object.freeze({ file, originalFilename: file.name, contentType }));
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
    if (this.disposed || this.getSnapshot().paused || this.active.has(id) || !this.intents.has(id) || item?.transfer !== 'transfer_failed' || item.cancellation) return;
    this.reconcile.add(id);
    this.store.patch(id, { transfer: 'local_queued', reason: null, error: '', bytesSent: 0, bytesTotal: null });
    this.start();
  }
  setPaused(paused: boolean): void {
    this.store.publish(this.getSnapshot().items.map((item) => Object.freeze(paused && item.transfer === 'local_queued' ? { ...item, transfer: 'paused' as const } : !paused && item.transfer === 'paused' ? { ...item, transfer: 'local_queued' as const } : item)), paused);
    if (!paused && this.started) this.pump();
  }
  cancellationReason(id: string): string | null {
    const item = this.getSnapshot().items.find(x => x.id === id);
    if (!item || this.disposed) return '項目已不存在。';
    if (item.cancellation) return '已有取消意圖；請確認目前狀態，不重複送出。';
    if (['canceled', 'client_rejected'].includes(item.transfer)) return '項目已結束。';
    if (item.acceptance !== 'staged') return null;
    if (!this.jobCancellation?.available() || !this.readJob) return '後端工作取消目前不可用或尚未確認。';
    if (item.followState !== 'observed' || !item.jobId || !item.jobState) return '尚未取得工作狀態。';
    if (!cancelable.has(item.jobState)) return '工作已終止或正在取消。';
    return null;
  }
  cancel(id: string): void { this.cancelMany([id]); }
  cancelMany(ids: readonly string[]): void {
    // Freeze the target set and publish cancellation intent before aborting or
    // allowing any scheduler callback to run. A later add is not in this batch.
    const selected = new Set(ids.filter(id => this.cancellationReason(id) === null));
    const items = this.getSnapshot().items.map(item => {
      if (!selected.has(item.id)) return item;
      if (item.acceptance === 'staged') {
        this.cancellationQueue.add(item.id);
        return Object.freeze({ ...item, cancellation: 'job_waiting' as const });
      }
      if (this.active.has(item.id) || item.acceptance === 'acceptance_unknown') {
        this.cancellationQueue.add(item.id);
        return Object.freeze({ ...item, cancellation: 'receipt_pending' as const });
      }
      this.drafts.delete(item.id); this.intents.delete(item.id); this.reconcile.delete(item.id);
      return Object.freeze({ ...item, transfer: 'canceled' as const, cancellation: 'confirmed' as const });
    });
    this.store.publish(items);
    for (const id of selected) this.active.get(id)?.abort();
    this.pumpCancellation();
  }
  recheckCancellation(id: string): void {
    const item = this.getSnapshot().items.find(x => x.id === id);
    if (!item || this.disposed || this.cancellationWork.has(id)) return;
    if (item.cancellation === 'receipt_unknown') {
      this.store.patch(id, { cancellation: 'receipt_pending' });
      this.cancellationQueue.add(id);
      this.pumpCancellation();
    } else if (item.cancellation === 'job_blocked' && this.jobCancellation?.available()) {
      this.store.patch(id, { cancellation: 'job_waiting' });
      this.cancellationQueue.add(id);
      this.pumpCancellation();
    } else if (item.cancellation === 'job_unknown' || item.cancellation === 'job_pending') {
      this.schedulePoll(0); // Read only; never replay an ambiguous mutation.
    }
  }
  private pumpCancellation(): void {
    if (this.disposed) return;
    for (const id of this.cancellationQueue) {
      if (this.cancellationWork.size >= 2) break;
      if (this.active.has(id) || this.cancellationWork.has(id)) continue;
      const item = this.getSnapshot().items.find(x => x.id === id);
      this.cancellationQueue.delete(id);
      if (!item) continue;
      const ctrl = new AbortController();
      this.cancellationWork.set(id, ctrl);
      void this.reconcileCancellation(item, ctrl).finally(() => {
        if (this.cancellationWork.get(id) === ctrl) this.cancellationWork.delete(id);
        this.pumpCancellation();
      });
    }
  }
  private async reconcileCancellation(item: QueueItem, ctrl: AbortController): Promise<void> {
    const id = item.id;
    const timer = setTimeout(() => ctrl.abort(), 10000);
    const valid = () => !this.disposed && this.cancellationWork.get(id) === ctrl;
    let sending = false;
    try {
      if (item.acceptance !== 'staged') {
        const intent = this.intents.get(id);
        const receipt = await this.api.lookupReceipt(item.idempotencyKey, { signal: ctrl.signal });
        if (!valid()) return;
        if (!receipt || !intent || receipt.idempotencyKey !== item.idempotencyKey || receipt.plan !== intent.plan) {
          // A missing receipt can race a late durable commit. Do not infer
          // non-acceptance from a single lookup and never resend canceled bytes.
          this.store.patch(id, { acceptance: 'acceptance_unknown', transfer: 'transfer_failed', cancellation: 'receipt_unknown', cancellationMessage: '尚未確認受理結果；可重新查詢收據，不會重傳。' });
          return;
        }
        this.accepted(id, receipt);
      }
      const current = this.getSnapshot().items.find(x => x.id === id);
      if (!current?.jobId || !this.readJob || !this.jobCancellation?.available()) {
        if (valid()) this.store.patch(id, { cancellation: 'job_blocked', cancellationMessage: '已受理；工作取消目前不可用。請確認後端狀態。' });
        return;
      }
      const job = await this.readJob(current.jobId, { signal: ctrl.signal });
      if (!valid()) return;
      if (job.id !== current.jobId || job.assetId !== current.assetId) throw new AppError('unavailable', '工作識別不符。');
      if (job.state === 'canceled' || finished.has(job.state) || job.state === 'cancel_requested') {
        this.store.patch(id, { cancellation: job.state === 'canceled' ? 'confirmed' : job.state === 'cancel_requested' ? 'job_pending' : 'finished', cancellationMessage: '已讀取後端工作狀態。' });
        this.schedulePoll(0);
        return;
      }
      if (!cancelable.has(job.state) || !this.jobCancellation.available() || ctrl.signal.aborted) {
        this.store.patch(id, { cancellation: 'job_blocked', cancellationMessage: '目前工作狀態或能力不可確認。' });
        return;
      }
      sending = true;
      this.store.patch(id, { cancellation: 'job_sending' });
      const result = await this.jobCancellation.request(job.id, { signal: ctrl.signal });
      if (!valid()) return;
      if (['confirmed','finished'].includes(this.getSnapshot().items.find(x=>x.id===id)?.cancellation??'')) return;
      this.store.patch(id, { cancellation: result.kind === 'ambiguous' ? 'job_unknown' : 'job_pending',
        cancellationMessage: result.kind === 'ambiguous' ? '取消結果未知；只會重新讀取工作。' : '後端已收到取消請求，等待終態。' });
      this.schedulePoll(0);
    } catch (error) {
      if (!valid()) return;
      const latest = this.getSnapshot().items.find(x => x.id === id);
      if (latest?.cancellation==='confirmed'||latest?.cancellation==='finished')return;
      const failure = safeError(error);
      const uncertain = ['acceptance_unknown', 'timeout', 'unavailable', 'offline', 'unknown', 'canceled'].includes(failure.code);
      this.store.patch(id, { cancellation: latest?.acceptance !== 'staged' ? 'receipt_unknown' : sending ? (uncertain ? 'job_unknown' : 'rejected') : 'job_blocked', cancellationMessage: failure.message });
      this.schedulePoll(0);
    } finally { clearTimeout(timer); }
  }
  remove(id: string): void {
    const item = this.getSnapshot().items.find((x) => x.id === id);
    if (!item || this.active.has(id) || this.cancellationWork.has(id) || item.acceptance === 'acceptance_unknown' || (item.acceptance === 'staged' && (!item.jobState || !finished.has(item.jobState))) || (item.cancellation && !['confirmed','finished','rejected'].includes(item.cancellation)) || (item.ingestion === 'needs_reconciliation' || item.storageUncertain)) return;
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
    for (const ctrl of this.cancellationWork.values()) ctrl.abort();
    this.cancellationWork.clear(); this.cancellationQueue.clear();
    this.active.clear(); this.polling.clear(); this.drafts.clear(); this.intents.clear(); this.reconcile.clear(); this.store.dispose();
  }
  private pump(): void {
    if (this.disposed || !this.started || this.getSnapshot().paused) return;
    for (const item of this.getSnapshot().items) {
      if (this.active.size >= this.config.maxConcurrent) break;
      const latest = this.getSnapshot().items.find(x=>x.id===item.id);
      if (this.getSnapshot().paused || latest?.transfer !== 'local_queued' || this.active.has(item.id) || latest.cancellation) continue;
      const intent = this.intents.get(item.id);
      if (!intent) continue;
      const ctrl = new AbortController(); this.active.set(item.id, ctrl);
      this.store.patch(item.id, { transfer: 'transferring', bytesSent: 0, bytesTotal: null });
      void this.run(item.id, intent, ctrl);
    }
  }
  private accepted(id: string, receipt: UploadReceipt): void {
    this.intents.delete(id); this.reconcile.delete(id);
    this.store.patch(id, { transfer: 'transferred', acceptance: 'staged', security: 'unknown', ingestion: 'unknown', ai: receipt.plan === storagePlan ? 'disabled' : 'unknown', plan: receipt.plan, ...(typeof receipt.writebackOptOut === 'boolean' ? { writebackOptOut: receipt.writebackOptOut } : {}), writebackReason: receipt.writebackReason ?? null, jobId: receipt.jobId, assetId: receipt.assetId, exactReused: receipt.exactReused===true, resolvedAssetId: receipt.resolvedAssetId??null, resolvedRevision: receipt.resolvedRevision??null, externalTransfer: receipt.externalTransfer, reason: null, error: '', followState: 'pending' });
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
      const cancellation = prior.cancellation && j.state === 'canceled' ? 'confirmed' as const : prior.cancellation && finished.has(j.state) ? 'finished' as const : prior.cancellation && j.state === 'cancel_requested' ? 'job_pending' as const : prior.cancellation;
      this.store.patch(item.id, { ...(cancellation ? { cancellation } : {}), jobState: j.state, jobCursor: j.cursor, plan: j.plan,
        storageUncertain: j.storageState==='uncertain'||j.storageState==='unresolved', security: securityState(j.securityState), ingestion: ingestionState(j.ingestionState ?? j.storageState), ai: j.plan === storagePlan ? 'disabled' : aiState(j.aiState), post: j.post,
        exactReused: j.exactReused===true, resolvedAssetId: j.resolvedAssetId??null, resolvedRevision: j.resolvedRevision??null,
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
      this.pumpCancellation();
      this.pump();
    }
  }
}
