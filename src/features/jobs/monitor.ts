import { AppError, safeError } from '../../core/errors.ts';
import type { Job, JobEvents, JobsAPI, JobStreamStatus } from './contract.ts';
import { terminalJob } from './runtime.ts';
import { appendJobEvent, type ObservedJobEvent } from './presentation.ts';
export type MonitorSnapshot = Readonly<{ job: Job | null; error: AppError | null; checking: boolean; stream: JobStreamStatus; recentEvents: readonly ObservedJobEvent[] }>;
export const initialMonitor: MonitorSnapshot = Object.freeze({ job: null, error: null, checking: true, stream: 'connecting', recentEvents: [] });
/** Snapshot-first, bounded, coalesced read-through monitor. SSE is invalidation,
 * not authority for job state or provider progress. No overlapping reads. */
export function observeJob(api: Pick<JobsAPI, 'getJob'>, events: JobEvents, id: string, notify: (snapshot: MonitorSnapshot) => void) {
  let snapshot = initialMonitor;
  let recentEvents: readonly ObservedJobEvent[] = [];
  let disposed = false, reading = false, dirty = false, streamStarted = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let controller: AbortController | null = null;
  let unsubscribe: (() => void) | undefined;
  function publish(patch: Partial<MonitorSnapshot>) {
    if (!disposed) { snapshot = Object.freeze({ ...snapshot, ...patch, recentEvents }); notify(snapshot); }
  }
  function schedule(delay = 300) {
    if (disposed) return;
    dirty = true;
    if (reading || timer !== undefined) return;
    timer = setTimeout(() => { timer = undefined; void read(); }, delay);
  }
  function connect(cursor: string) {
    streamStarted = true;
    try {
      unsubscribe = events.subscribe({ jobId: id, afterCursor: cursor }, (event) => {
        if (disposed || event.jobId !== id) return;
        recentEvents = appendJobEvent(recentEvents, id, event, new Date().toISOString());
        schedule();
      }, (status) => {
        if (disposed) return;
        const previous = snapshot.stream;
        publish({ stream: status });
        if (status === 'resync_required' || (status === 'connected' && previous === 'offline')) schedule();
      });
    } catch { publish({ stream: 'closed' }); }
  }
  async function read(): Promise<void> {
    if (disposed || reading) return;
    dirty = false; reading = true;
    const ctrl = new AbortController(); controller = ctrl;
    publish({ checking: true });
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let abort: (() => void) | undefined;
    try {
      const result = await Promise.race([
        api.getJob(id, { signal: ctrl.signal }),
        new Promise<never>((_, reject) => {
          abort = () => reject(new AppError('canceled', 'Job read canceled.'));
          ctrl.signal.addEventListener('abort', abort, { once: true });
          timeout = setTimeout(() => { reject(new AppError('timeout', 'Job read timed out.')); ctrl.abort(); }, 10000);
        }),
      ]);
      if (disposed || ctrl.signal.aborted) return;
      if (result.id !== id || (snapshot.job && Number(result.cursor) < Number(snapshot.job.cursor))) throw new AppError('unavailable', '收到過期或不相符的任務快照。');
      publish({ job: result, error: null });
      if (!streamStarted && !dirty) {
        if (terminalJob(result.state)) publish({ stream: 'closed' });
        else connect(result.cursor);
      }
    } catch (error) {
      if (!disposed) publish({ error: safeError(error) });
    } finally {
      if (timeout !== undefined) clearTimeout(timeout);
      if (abort) ctrl.signal.removeEventListener('abort', abort);
      controller = null; reading = false;
      if (!disposed) { publish({ checking: dirty }); if (dirty) schedule(); }
    }
  }
  function refresh() {
    if (disposed) return;
    unsubscribe?.(); unsubscribe = undefined; streamStarted = false;
    publish({ stream: 'connecting', checking: true }); schedule(0);
  }
  // Loss of the SSE stream is not proof that the job stopped. Poll only while
  // unconfirmed/nonterminal, and do not keep probing authorization failures.
  const poll = setInterval(() => {
    if (snapshot.error && ['unauthenticated', 'forbidden', 'not_found', 'validation'].includes(snapshot.error.code)) return;
    if (!snapshot.job && snapshot.error?.code === 'offline') return;
    if (snapshot.error || ((!snapshot.job || !terminalJob(snapshot.job.state)) && snapshot.stream !== 'connected')) schedule(0);
  }, 5000);
  void read();
  return { refresh, dispose() {
    disposed = true; unsubscribe?.(); controller?.abort();
    clearInterval(poll); if (timer !== undefined) clearTimeout(timer);
  } };
}
