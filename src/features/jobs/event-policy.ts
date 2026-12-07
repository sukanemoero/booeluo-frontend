import type { JobEvent } from './contract.ts';
/** Event IDs are opaque. Only explicit revisions/generations may order events. */
export function classifyEvent(snapshot: {
  id: string;
  revision: number;
  generation: string;
}, event: JobEvent): 'ignore' | 'invalidate' | 'resync' {
  if (event.jobId !== snapshot.id)
    return 'ignore';
  if (event.kind === 'resync_required' || event.generation !== snapshot.generation)
    return 'resync';
  if (event.revision <= snapshot.revision)
    return 'ignore';
  return event.revision === snapshot.revision + 1 ? 'invalidate' : 'resync';
}
