import { createUuidV4 } from '../../core/uuid.ts';
import type { CoreRegistryAPI } from '../core-registry/index.ts';
import { checkIntent, type CoreProfileSelection, type RecoveryAPI } from '../image-recovery/index.ts';
import type { LibraryAPI } from '../library/index.ts';
import type { UploadQueuePort } from './queue-model.ts';

const targets = [
  ['vision', 'vision', '畫面描述'], ['content_rating', 'content_rating', '內容分級'],
  ['embed_image', 'embedding', '整張圖片向量'], ['embed_semantic', 'semantic', '語意向量'],
  ['embed_subject', 'subject', '主體向量'], ['embed_affective', 'affective', '氛圍向量'],
  ['embed_enriched', 'enriched', '增強向量'],
] as const;
type Input = { drafts: readonly string[] } | { posts: readonly string[] };
type Plan = { profile: CoreProfileSelection; capability: string; input: Input; transfer: boolean; run: boolean };
type Row = Readonly<{
  key: string; name: string; draft?: string; receiptKey?: string; ingestion?: string; post?: string;
  state: 'waiting' | 'ready' | 'checking' | 'approving' | 'sending' | 'accepted' | 'skipped' | 'unknown';
  message?: string; job?: string;
}>;
type Snapshot = Readonly<{ running: boolean; label: string; rows: readonly Row[] }>;
const empty: Snapshot = { running: false, label: '', rows: [] };
const validId = (v: string) => /^[1-9][0-9]{0,15}$/.test(v) && Number.isSafeInteger(Number(v));
export function parsePostIds(raw: string) {
  const ids = raw.trim().split(/[\s,，]+/);
  return ids.length <= 100 && ids.every(validId) && new Set(ids).size === ids.length ? ids : [];
}

type Recovery = Pick<RecoveryAPI, 'personalAnalysisProfile' | 'coreProfiles' | 'verifyCoreProfile' | 'processing' | 'pending' | 'submit'>;
type Media = Pick<LibraryAPI, 'getNativeMediaLink' | 'linkNativeMedia' | 'setNativeTransferApproval'>;

// One in-memory batch per signed-in app. The storage admission stays independent.
// Do not resume paid requests on reload, unknown acceptance, or a change of account.
export class CoreAnalysisBatch {
  private snapshot = empty;
  private listeners = new Set<() => void>();
  private controller: AbortController | null = null;
  private unwatch?: () => void;
  private claimed = new Set<string>();
  private queue: Pick<UploadQueuePort, 'getSnapshot' | 'subscribe'>;
  private media: Media;
  private registry: Pick<CoreRegistryAPI, 'getRevision'>;
  readonly recovery: Recovery;
  constructor(queue: CoreAnalysisBatch['queue'], media: Media, recovery: Recovery, registry: CoreAnalysisBatch['registry']) {
    this.queue = queue;
    this.media = media;
    this.recovery = recovery;
    this.registry = registry;
  }
  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private publish(snapshot: Snapshot) {
    this.snapshot = snapshot;
    for (const listener of this.listeners) listener();
  }
  private update(key: string, patch: Partial<Row>) {
    this.publish({ ...this.snapshot, rows: this.snapshot.rows.map(r => r.key === key ? { ...r, ...patch } : r) });
  }
  async options(profile: CoreProfileSelection, signal: AbortSignal) {
    const { resourceId, revisionId } = profile;
    await this.recovery.verifyCoreProfile(profile, { signal });
    const rev = await this.registry.getRevision(resourceId, revisionId, undefined, { signal });
    if (rev.kind !== 'profile' || rev.resourceId !== resourceId || rev.id !== revisionId ||
        (rev.settings.workflow_contract ?? 'analysis') !== 'analysis') return [];
    return targets.filter(([, role]) => rev.bindings.some(b => b.role === role));
  }
  start(plan: Plan, confirmUpload?: () => boolean) {
    if (this.controller || plan.transfer !== true || plan.run !== true) return false;
    const target = targets.find(([id]) => id === plan.capability);
    const profile = Object.freeze({ ...plan.profile });
    if (!target || !validId(String(profile.resourceId)) || !validId(String(profile.revisionId))) return false;
    const input = plan.input;
    let rows: Row[];
    if ('drafts' in input) {
      const drafts = this.queue.getSnapshot().items.filter(i => i.transfer === 'awaiting_confirmation');
      if (!drafts.length || drafts.length !== input.drafts.length || drafts.some((i, n) => i.id !== input.drafts[n])) return false;
      rows = drafts.map(i => ({ key: createUuidV4(), draft: i.id, receiptKey: i.idempotencyKey, name: i.name, state: 'waiting' }));
      if (!confirmUpload?.()) return false;
    } else {
      if (!input.posts.length || input.posts.length > 100 || !input.posts.every(validId) ||
          new Set(input.posts).size !== input.posts.length) return false;
      rows = input.posts.map(post => ({ key: createUuidV4(), name: 'Post #' + post, post, state: 'ready' }));
    }
    const ctrl = new AbortController();
    this.controller = ctrl;
    this.claimed = new Set();
    const pump = () => this.pump(profile, target[0], ctrl);
    this.publish({ running: true, label: `${profile.name} · #${profile.resourceId} rev ${profile.revisionId} · ${target[2]}`, rows });
    this.unwatch = this.queue.subscribe(pump);
    pump();
    return true;
  }
  private pump(profile: CoreProfileSelection, capability: string, ctrl: AbortController) {
    if (this.controller !== ctrl) return;
    const queue = this.queue.getSnapshot();
    for (const row of this.snapshot.rows) {
      if (row.state !== 'waiting') continue;
      const item = queue.items.find(i => i.id === row.draft && i.idempotencyKey === row.receiptKey);
      if (!item || item.cancellation || ['transfer_failed', 'blocked', 'client_rejected', 'canceled'].includes(item.transfer) ||
          item.acceptance === 'acceptance_unknown' || item.storageUncertain) {
        this.update(row.key, { state: 'skipped', message: '儲存中斷或尚未確認，請先查核收據。' });
      } else if (item.transfer === 'transferred') {
        const post = item.post;
        this.update(row.key, item.plan === 'core-direct-ingestion' && item.ingestion === 'stored' && item.security === 'passed' &&
          item.ingestionId && post?.instanceId === 'core' && post.postId === item.resolvedAssetId && post.postId === item.assetId
          ? { state: 'ready', post: post.postId, ingestion: item.ingestionId }
          : { state: 'skipped', message: '沒有符合的發佈收據。' });
      }
    }
    let slots = 2 - this.snapshot.rows.filter(r => ['checking', 'approving', 'sending'].includes(r.state)).length;
    for (const row of this.snapshot.rows) {
      if (row.state !== 'ready' || !row.post || slots <= 0) continue;
      if (this.claimed.has(row.post)) {
        this.update(row.key, { state: 'skipped', message: '同一圖片不重複送出。' });
        continue;
      }
      slots--;
      this.claimed.add(row.post);
      this.update(row.key, { state: 'checking' });
      void this.dispatch(row, profile, capability, ctrl.signal).finally(() => this.pump(profile, capability, ctrl));
    }
    if (!this.snapshot.rows.some(r => ['waiting', 'ready', 'checking', 'approving', 'sending'].includes(r.state))) {
      this.unwatch?.();
      this.controller = null;
      this.publish({ ...this.snapshot, running: false });
    }
  }
  private async dispatch(row: Row, profile: CoreProfileSelection, capability: string, signal: AbortSignal) {
    const ref = { instanceId: 'core', postId: row.post! };
    const ctx = { signal };
    let message = 'Profile 或圖片目前不可用。';
    let uncertain = false;
    try {
      const media = this.media;
      if (!media.getNativeMediaLink || !media.linkNativeMedia || !media.setNativeTransferApproval) throw Error();
      if (!(await this.options(profile, signal)).some(([id]) => id === capability)) throw Error();
      const source = await media.getNativeMediaLink(ref, ctx);
      if (row.ingestion && row.ingestion !== source.ingestionId) throw Error();
      signal.throwIfAborted();
      const link = source.state === 'linked' ? source : await media.linkNativeMedia(ref, ctx);
      if (!link.assetId || link.assetRevision === null || link.generation === null || link.transferApproved === null ||
          !link.analysisReady || link.sha256 !== source.sha256 || link.ingestionId !== source.ingestionId) throw Error();
      message = '此圖片已有待查證的請求，或缺少必要的分析結果。';
      if (this.recovery.pending(link.assetId) || (capability.startsWith('embed_') && capability !== 'embed_image' && !link.snapshot)) throw Error();
      if (!link.transferApproved) {
        const before = await this.recovery.processing(link.assetId, ctx);
        if (before.busy || before.blocked || before.storage !== 'stored' || !before.coreProfileApply ||
            before.revision !== link.assetRevision || before.generation !== link.generation) throw Error();
        signal.throwIfAborted();
        this.update(row.key, { state: 'approving' });
        message = '請至圖片詳情確認外傳授權。';
        uncertain = true;
        await media.setNativeTransferApproval(ref, link, true, ctx);
        uncertain = false;
      }
      const latest = await media.getNativeMediaLink(ref, ctx);
      if (!latest.transferApproved || !latest.analysisReady || latest.assetId !== link.assetId ||
          latest.assetRevision !== link.assetRevision || latest.generation !== link.generation ||
          latest.ingestionId !== link.ingestionId || latest.sha256 !== link.sha256) throw Error();
      const intent = { assetId: link.assetId, revision: link.assetRevision, generation: link.generation,
        capability, mode: 'reprocess' as const, key: row.key, coreProfile: profile };
      const status = await this.recovery.processing(link.assetId, ctx);
      message = '此圖片目前不符合分析條件，請檢查版本、前置結果與執行狀態。';
      if (checkIntent(status, intent)) throw Error();
      signal.throwIfAborted();
      this.update(row.key, { state: 'sending' });
      message = '無法確認送出結果，請先查核工作紀錄。';
      uncertain = true;
      const job = await this.recovery.submit(intent, ctx);
      if (!signal.aborted) this.update(row.key, { state: 'accepted', job: job.id });
    } catch {
      if (!signal.aborted) this.update(row.key, { state: uncertain ? 'unknown' : 'skipped', message });
    }
  }
  stop() {
    this.unwatch?.();
    this.controller?.abort();
    this.controller = null;
    this.publish({ ...this.snapshot, running: false, rows: this.snapshot.rows.map(r =>
      r.state === 'sending' || r.state === 'approving' ? { ...r, state: 'unknown', message: '請查核外傳授權與工作紀錄。' } :
        ['waiting', 'ready', 'checking'].includes(r.state) ? { ...r, state: 'skipped', message: '已停止。' } : r) });
  }
  clearSession() {
    this.stop();
    this.claimed.clear();
    this.publish(empty);
  }
}
