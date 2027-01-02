import type { RuntimeConfig } from './config.ts';
import { capabilityContext, createCapabilityCatalog, createDeferredPorts } from './capabilities.ts';
import { createUploadTransport } from '../infrastructure/http/upload.ts';
import { createEventStreamTransport } from '../infrastructure/http/events.ts';
import { createRecoveryAPI } from '../features/image-recovery/index.ts';
import { createCredentialsAPI } from '../infrastructure/http/credentials.ts';
import {mapUxFeatures,mapBuildInfo} from '../features/core-registry/index.ts';
import {createBackendUxExtensionsAPI,createCoreLibraryExtensionsAPI} from '../features/library/index.ts';
import { record, createHttpClient, type AuthTransportOptions } from '../infrastructure/http/client.ts';
import { AuthController, createAccountAPI, createLiveAuthSessionAPI, createCoreAccountNameReader } from '../features/auth/index.ts';
import { createLiveCoreRegistryAPI } from '../features/core-registry/index.ts';
import { createConnectionAPI } from '../features/connection/index.ts';
import { createOfflineLibraryAPI, createLiveLibraryAPI, createCoreLibraryAPI, createCoreUploadViewer, DeletionController,createFavoritedByAPI } from '../features/library/index.ts';
import { CoreAnalysisBatch, createOfflineUploadAPI, createLiveUploadAPI, createCoreUploadAPI, LiveUploadQueue, UploadQueue, reconnectQueueBlock } from '../features/upload/index.ts';
import { createOfflineSearchAPI, createLiveTextSearch } from '../features/search/index.ts';
import { createOfflineAnalysisAPI, createLiveAnalysisRead, createAssetViewerRead,createKnowledgeCorrectionAPI } from '../features/analysis/index.ts';
import { createOfflineJobsAPI, createOfflineJobEvents, createLiveJobsAPI, createLiveJobEvents, createJobMaintenanceAPI } from '../features/jobs/index.ts';
import { createLiveOperationsAPI,createOperationsMaintenanceAPI,createLiveManagedAIAPI } from '../features/system/index.ts';
import { createOfflineSystemAPI, createLiveSystemAPI, StatusController } from '../features/system/index.ts';
/** Static composition, one scope per bootstrap. UI receives narrow feature dependencies. */
export function createScope(config: RuntimeConfig) {
  const bffAuth = config.dataSource.mode === 'live' && config.dataSource.bffAuth === true;
  let csrfReader: () => string | null = () => null;
  let onUnauthorized: () => void = () => {};
  let clearSessionScopedState: () => void = () => {};
  const authOptions: AuthTransportOptions = bffAuth
    ? { credentials: 'same-origin', getCsrfToken: () => csrfReader(), onUnauthorized: () => onUnauthorized() }
    : { credentials: 'omit' };
  const http = config.dataSource.mode === 'live' ? createHttpClient(fetch, authOptions) : null;
  const auth = new AuthController(http && bffAuth ? createLiveAuthSessionAPI(http) : null, bffAuth, () => clearSessionScopedState());
  csrfReader = () => auth.getCsrfToken();
  onUnauthorized = () => {
    if (!auth.getSnapshot().checking) void auth.check();
  };
  const coreRegistry = http && config.dataSource.coreConfigured === true ? createLiveCoreRegistryAPI(http) : null;
  const credentials = http && config.dataSource.coreConfigured === true ? createCredentialsAPI(authOptions) : null;
  const status = new StatusController(
    http ? createLiveSystemAPI(http, config.modules.system.checkTimeoutMs, { ...config.dataSource, isAuthenticated: () => auth.getSnapshot().authenticated }) : createOfflineSystemAPI(),
    config.modules.system.checkTimeoutMs,
    config.dataSource.mode,
  );
  const upload = http
    ? (config.dataSource.coreConfigured === true ? createCoreUploadAPI(http, authOptions,
      () => status.getSnapshot().services.some(s => s.id === 'scanner' && s.reason === 'core_ingestion_disabled')) : createLiveUploadAPI(http, createUploadTransport(authOptions)))
    : createOfflineUploadAPI();
  const jobs = http ? createLiveJobsAPI(http) : createOfflineJobsAPI();
  const deferred = createDeferredPorts(http);
  const capabilities = createCapabilityCatalog(config, deferred);
  const queue = http ? new LiveUploadQueue(config.modules.upload, upload, jobs.getJob, {
    available: () => capabilities.resolve(capabilityContext(config.dataSource.mode, status.getSnapshot()))['jobs.workspace']?.canInvoke === true,
    request: jobs.requestCancel,
  }) : new UploadQueue(config.modules.upload);
  const recovery=http?createRecoveryAPI(http,coreRegistry):null;
  clearSessionScopedState = () => {
    analysisBatch?.clearSession();
    recovery?.clearSession();
    if (queue instanceof LiveUploadQueue) queue.clearSession();
  };
  const library = http
    ? (config.dataSource.coreConfigured === true ? createCoreLibraryAPI(http) : createLiveLibraryAPI(http))
    : createOfflineLibraryAPI();
  const analysisBatch = coreRegistry && recovery && config.modules.jobs.enabled && config.modules.analysis.enabled &&
    upload.admission === 'core-storage-only' ? new CoreAnalysisBatch(queue, library, recovery, coreRegistry) : null;
  const assetViewer = http ? createAssetViewerRead(http) : null;
  const deletion=http?new DeletionController(http,library,()=>capabilities.resolve(capabilityContext(config.dataSource.mode,status.getSnapshot()))['library.soft-delete']?.canInvoke===true):null;
  return {
    connection: config.dataSource.runtimeId && http ? createConnectionAPI(http) : null,
    connectionApplyBlock(): string | null {
      if (analysisBatch?.getSnapshot().running) return '請先等待批次分析送出完畢，或停止後續分析，再套用連線。';
      return reconnectQueueBlock(queue.getSnapshot()) ?? (deletion && Object.values(deletion.getSnapshot()).some(r => r.phase === 'pending' || r.phase === 'unknown') ? '目前分頁有尚未確認的刪除操作。請先完成對帳，再套用連線。' : null);
    },
    accounts: http && bffAuth && library.corePosts ? createAccountAPI(http) : null,
    accountName: http && bffAuth && library.corePosts ? createCoreAccountNameReader(http) : null,
    coreExtras: http && library.corePosts ? createCoreLibraryExtensionsAPI(http) : null,
    backendExtras: http ? createBackendUxExtensionsAPI(http) : null,
    backendBuildInfo: http ? async(signal:AbortSignal)=>mapBuildInfo(await http.get('/v1/build-info',undefined,{signal})):null,
    backendFeatures: http ? async(signal:AbortSignal)=>mapUxFeatures(record(await http.get('/v1/capabilities',undefined,{signal})).ux_features) : null,
    config, auth, coreRegistry, credentials, status, queue, deferred, capabilities,
    adminWrites: async () => { if(!http)return false; const v=await http.get('/v1/frontend/diagnostics'); return !!v && typeof v==='object' && 'admin_writes_enabled' in v && v.admin_writes_enabled===true; },
    recovery, analysisBatch,
    operations: http ? createLiveOperationsAPI(http) : null,
    managedAI: http ? createLiveManagedAIAPI(http) : null,
    operationsMaintenance:http?createOperationsMaintenanceAPI(http):null,
    library, deletion,favoritedBy:http?createFavoritedByAPI(http):null,
    upload,
    search: config.modules.search.enabled ? createOfflineSearchAPI() : null,
    analysis: config.modules.analysis.enabled ? createOfflineAnalysisAPI() : null,
    liveSearch: http && config.modules.search.enabled ? createLiveTextSearch(http) : null,
    corrections:http&&config.modules.analysis.enabled?createKnowledgeCorrectionAPI(http):null,
    liveAnalysis: http && config.modules.analysis.enabled ? createLiveAnalysisRead(http) : null,
    assetViewer, uploadViewer: library.corePosts ? createCoreUploadViewer(library) : assetViewer,
    jobs,
    jobMaintenance:http?createJobMaintenanceAPI(http):null,
    events: http ? createLiveJobEvents(createEventStreamTransport(fetch, authOptions)) : createOfflineJobEvents(),
    dispose() { analysisBatch?.clearSession(); auth.dispose(); status.dispose(); queue.dispose(); deletion?.dispose(); },
  };
}
export type AppScope = ReturnType<typeof createScope>;
