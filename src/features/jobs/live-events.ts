import type { EventStreamTransport } from '../../infrastructure/http/events.ts';
import { integer, invalidResponse, record, uuid } from '../../infrastructure/http/client.ts';
import { AppError } from '../../core/errors.ts';
import type { JobEvent, JobEvents } from './contract.ts';
import { classifyEvent } from './event-policy.ts';
/** This policy owns job sequencing, not the SSE transport or job state. */
export function createLiveJobEvents(transport: EventStreamTransport): JobEvents {
  return { subscribe(scope, onEvent, onStatus) {
    const jobId = uuid(scope.jobId);
    let seq = scope.afterCursor === null ? 0 : Number(scope.afterCursor);
    if (!Number.isSafeInteger(seq) || seq < 0) return invalidResponse();
    let stopped = false;
    let failures = 0;
    let controller: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function stop() {
      stopped = true;
      controller?.abort();
      if (timer !== undefined) clearTimeout(timer);
    }
    function retry() {
      if (stopped) return;
      onStatus('offline');
      if (++failures > 8) { stop(); onStatus('closed'); return; }
      timer = setTimeout(() => { void connect(); }, Math.min(1000 * 2 ** (failures - 1), 15000));
    }
    async function connect() {
      if (stopped) return;
      const current = new AbortController();
      controller = current;
      onStatus('connecting');
      try {
        await transport.read('/v1/jobs/' + jobId + '/events', String(seq), current.signal, (frame) => {
          if (stopped) return false;
          const data = record(JSON.parse(frame.data) as unknown);
          if (frame.event === 'reset') {
            seq = integer(data.resume_from);
            if (seq < 0) return invalidResponse();
            onStatus('resync_required');
            onEvent({ jobId, seq, kind: 'resync_required' });
            return true;
          }
          if (frame.event === 'end') {
            const end = integer(data.last_seq);
            if (end < 0) return invalidResponse();
            onEvent({ jobId, seq: end, kind: 'end' });
            stop(); onStatus('closed'); return false;
          }
          if (data.job_id !== jobId) return true;
          const next = integer(data.seq);
          if (next < 1 || frame.id !== String(next)) return invalidResponse();
          const event: JobEvent = { jobId, seq: next, kind: 'changed' };
          const decision = classifyEvent({ id: jobId, seq }, event);
          if (decision === 'ignore') return true;
          seq = next;
          failures = 0;
          onEvent(decision === 'resync' ? { ...event, kind: 'resync_required' } : event);
          return true;
        }, () => { if (!stopped) onStatus('connected'); });
      } catch (error) {
        if (error instanceof AppError && ['unauthenticated', 'forbidden', 'not_found', 'validation'].includes(error.code)) {
          if (!stopped) { stop(); onStatus('closed'); }
          return;
        }
      }
      retry();
    }
    void connect();
    return stop;
  } };
}
