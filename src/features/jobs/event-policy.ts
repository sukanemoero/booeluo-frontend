import type { JobEvent } from './contract.ts';
/** The backend's per-job sequence is distinct from the asset revision. */
export function classifyEvent(snapshot: { id: string; seq: number }, event: JobEvent): 'ignore' | 'invalidate' | 'resync' {
  if (event.jobId !== snapshot.id) return 'ignore';
  if (event.kind === 'resync_required' || event.kind === 'end') return 'resync';
  if (event.seq <= snapshot.seq) return 'ignore';
  return event.seq === snapshot.seq + 1 ? 'invalidate' : 'resync';
}
