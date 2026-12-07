import type { RuntimeConfig } from './config.ts';
import { createOfflineLibraryAPI } from '../features/library/index.ts';
import { createOfflineUploadAPI, UploadQueue } from '../features/upload/index.ts';
import { createOfflineSearchAPI } from '../features/search/index.ts';
import { createOfflineAnalysisAPI } from '../features/analysis/index.ts';
import { createOfflineJobsAPI, createOfflineJobEvents } from '../features/jobs/index.ts';
import { createOfflineSystemAPI, StatusController } from '../features/system/index.ts';
/** Static composition, one scope per bootstrap. UI receives narrow feature dependencies. */
export function createScope(config: RuntimeConfig) {
  const status = new StatusController(createOfflineSystemAPI(), config.modules.system.checkTimeoutMs);
  const queue = new UploadQueue(config.modules.upload);
  return {
    config, status, queue,
    library: createOfflineLibraryAPI(),
    upload: createOfflineUploadAPI(),
    search: config.modules.search.enabled ? createOfflineSearchAPI() : null,
    analysis: config.modules.analysis.enabled ? createOfflineAnalysisAPI() : null,
    jobs: createOfflineJobsAPI(),
    events: createOfflineJobEvents(),
    dispose() { status.dispose(); queue.dispose(); },
  };
}
export type AppScope = ReturnType<typeof createScope>;
