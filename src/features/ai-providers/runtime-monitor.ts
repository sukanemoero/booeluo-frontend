import { AppError, safeError } from '../../core/errors.ts';
import type { CoreRegistryAPI, CoreResourceKind, CoreRuntimeStatus } from '../core-registry/index.ts';

export function runtimeBlockers(value: CoreRuntimeStatus): string[] {
  const issues: string[] = [];
  if (value.adapter === 'unsupported') issues.push('設定或政策不相容');
  if (value.destination === 'blocked') issues.push('端點政策阻擋');
  if (value.credential === 'missing') issues.push('憑證版本不存在或已撤銷');
  else if (value.credential === 'unpinned') issues.push('尚未固定憑證版本');
  else if (value.credential === 'unavailable') issues.push('無法確認憑證版本');
  if (value.budget === 'missing') issues.push('尚未設定預算帳戶');
  else if (value.budget === 'attempts_exhausted') issues.push('嘗試額度已耗盡');
  else if (value.budget === 'no_paid_capacity') issues.push('無剩餘付費額度');
  else if (value.budget === 'unavailable') issues.push('無法確認預算帳戶');
  if (value.observation.state === 'unavailable') issues.push('無法讀取近期推論紀錄');
  return issues;
}

export type RuntimeTarget = Readonly<{ kind: CoreResourceKind; id: number; revision: number }>;
type Snapshot = Readonly<{ data: CoreRuntimeStatus | null; error: AppError | null; checking: boolean }>;
type Listener = () => void;
type Entry = {
  target: RuntimeTarget;
  listeners: Set<Listener>;
  value: Snapshot;
  next: number;
  confirmed: number;
  pending: AbortController | null;
};

const empty: Snapshot = Object.freeze({ data: null, error: null, checking: false });
const key = (t: RuntimeTarget) => [t.kind, t.id, t.revision].join('/');
const interval = 30_000;
const parallelism = 2;

// One instance per authenticated workspace. The only capability supplied is the
// passive runtime-status GET. Explicit TCP/TLS probes never enter this scheduler.
export class RuntimeMonitor {
  private readonly entries = new Map<string, Entry>();
  private visible = false;
  private active = 0;
  private readonly read: NonNullable<CoreRegistryAPI['getRuntimeStatus']>;
  private readonly now: () => number;

  constructor(read: NonNullable<CoreRegistryAPI['getRuntimeStatus']>, now = Date.now) {
    this.read = read;
    this.now = now;
  }

  snapshot(target: RuntimeTarget): Snapshot {
    return this.entries.get(key(target))?.value ?? empty;
  }

  watch(target: RuntimeTarget, listener: Listener): () => void {
    // Strategy does not expose an independent runtime-status endpoint.
    if (target.kind === 'strategy') return () => {};
    const id = key(target);
    const entry: Entry = this.entries.get(id) ?? {
      target, listeners: new Set(), value: empty, next: 0, confirmed: 0, pending: null,
    };
    this.entries.set(id, entry);
    entry.listeners.add(listener);
    this.tick();
    return () => {
      entry.listeners.delete(listener);
      if (entry.listeners.size) return;
      entry.pending?.abort();
      // Only reuse recent, successful snapshots when switching list and detail.
      if (entry.pending || entry.value.error || !entry.value.data || entry.next <= this.now()) {
        this.entries.delete(id);
      }
    };
  }

  setVisible(visible: boolean) {
    this.visible = visible;
    if (visible) { this.tick(); return; }
    for (const [id, entry] of this.entries) {
      entry.pending?.abort();
      if (!entry.listeners.size) { this.entries.delete(id); continue; }
      entry.next = 0;
      this.publish(entry, empty);
    }
  }

  refresh(target: RuntimeTarget) {
    const entry = this.entries.get(key(target));
    if (!entry || entry.pending) return;
    entry.next = 0;
    this.tick();
  }

  tick() {
    if (!this.visible) return;
    const now = this.now();
    for (const [id, entry] of this.entries) {
      if (!entry.listeners.size) {
        if (entry.next <= now) this.entries.delete(id);
        continue;
      }
      if (entry.value.data && now - entry.confirmed >= 2 * interval) {
        this.publish(entry, { ...entry.value, data: null });
      }
      if (this.active < parallelism && !entry.pending && entry.next <= now) void this.load(entry);
    }
  }

  private publish(entry: Entry, value: Snapshot) {
    entry.value = value;
    for (const fn of entry.listeners) fn();
  }

  private async load(entry: Entry) {
    const { id, revision, kind } = entry.target;
    const controller = new AbortController();
    entry.pending = controller;
    this.active++;
    this.publish(entry, { ...entry.value, checking: true });
    const timeout = AbortSignal.timeout(12_000);
    try {
      const signal = AbortSignal.any([controller.signal, timeout]);
      const data = await this.read(id, revision, { signal });
      signal.throwIfAborted();
      if (controller.signal.aborted) return;
      if (data.resourceId !== id || data.revisionId !== revision || data.kind !== kind) {
        throw new AppError('conflict', '回傳版本不符，請重新確認資源。');
      }
      entry.confirmed = this.now();
      entry.next = entry.confirmed + interval;
      this.publish(entry, { data, error: null, checking: false });
    } catch (cause) {
      if (controller.signal.aborted) return;
      const error = timeout.aborted ? new AppError('timeout', '狀態查詢逾時。') : safeError(cause);
      const retry = ['offline', 'timeout', 'unavailable', 'rate_limited'].includes(error.code);
      // Never show a prior caller's observation after access loss or a revision conflict.
      entry.next = retry ? this.now() + 2 * interval : Infinity;
      const data = retry && this.now() - entry.confirmed < 2 * interval ? entry.value.data : null;
      this.publish(entry, { data, error, checking: false });
    } finally {
      entry.pending = null;
      this.active--;
      this.tick();
    }
  }
}
