import { offline } from '../../core/errors.ts';
import type { JobEvents, JobsAPI } from './contract.ts';
export function createOfflineJobsAPI(): JobsAPI {
  return {
    listJobs: (_query, context) => offline(context?.signal), getJob: (_id, context) => offline(context?.signal),
    listFailures: (_id, _query, context) => offline(context?.signal),
    requestRetry: (_id, context) => offline(context?.signal), requestCancel: (_id, context) => offline(context?.signal),
  };
}
export function createOfflineJobEvents(): JobEvents {
  return {
    subscribe: (_scope, _onEvent, onStatus) => {
      let active = true; queueMicrotask(() => {
        if (active)
          onStatus('offline');
      }); return () => { active = false; };
    }
  };
}
