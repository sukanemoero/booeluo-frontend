import type { JsonClient } from '../../infrastructure/http/client.ts';
import { array, integer, invalidResponse, record, string, uuid } from '../../infrastructure/http/client.ts';
import { AppError } from '../../core/errors.ts';
import type { Job, JobsAPI } from './contract.ts';
import { jobState, mapFailurePage, mapRuntime, mapStep } from './runtime.ts';
function nullableText(value: unknown): string | null { return value == null ? null : string(value); }
function timestamp(value:unknown):string|null {
  return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T[\d:.+-]+Z?$/.test(value)&&Number.isFinite(Date.parse(value))?value:null;
}
export function mapJob(value: unknown): Job {
  const v = record(value);
  const asset = record(v.asset);
  const storage = v.storage == null ? null : record(v.storage);
  const dimensions = v.dimensions == null ? null : record(v.dimensions);
  const security = dimensions?.security == null ? null : record(dimensions.security);
  const storageState = nullableText(storage?.state);
  const post = storageState === 'stored' && typeof storage?.booru_instance === 'string' && typeof storage.post_id === 'number' && Number.isSafeInteger(storage.post_id) && storage.post_id > 0
    ? { instanceId: storage.booru_instance, postId: String(storage.post_id) } : null;
  const seq = integer(v.last_event_seq);
  if (seq < 0) return invalidResponse();
  return {
    id: uuid(v.id), assetId: uuid(asset.id), plan: string(v.plan_version), post, state: jobState(v.state), revision: integer(asset.revision), cursor: String(seq),
    ...(typeof v.configuration_revision==='number'&&Number.isSafeInteger(v.configuration_revision)&&v.configuration_revision>0?{configurationRevision:v.configuration_revision}:{}),
    ...(Object.hasOwn(v,'created_at')?{createdAt:timestamp(v.created_at)}:{}),
    ...(Object.hasOwn(v,'updated_at')?{updatedAt:timestamp(v.updated_at)}:{}),
    ...(Object.hasOwn(v,'finished_at')?{finishedAt:timestamp(v.finished_at)}:{}),
    ...(Object.hasOwn(v,'cancel_requested_at')?{cancelRequestedAt:timestamp(v.cancel_requested_at)}:{}),
    imageStored: storageState === null ? null : storageState === 'stored', storageState,
    securityState: nullableText(security?.state), aiState: nullableText(dimensions?.ai),
    ingestionState: storage?.exact_reused === true ? 'duplicate' : nullableText(dimensions?.ingestion), previewAvailable: security?.preview_available === true,
    exactReused: storage?.exact_reused === true,
    resolvedAssetId: storage?.resolved_asset_id == null ? null : uuid(storage.resolved_asset_id),
    resolvedRevision: storage?.resolved_asset_revision == null ? null : integer(storage.resolved_asset_revision),
    partial: typeof v.partial === 'boolean' ? v.partial : null,
    missingEvidence: v.missing_evidence == null ? [] : array(v.missing_evidence).map(string),
    steps: v.steps == null ? null : array(v.steps).map((raw) => mapStep(raw, seq)),
    ...mapRuntime(v, dimensions),
  };
}
export function createLiveJobsAPI(http: JsonClient): JobsAPI {
  async function action(id: string, name: 'retry' | 'cancel', context?: Parameters<JobsAPI['getJob']>[1]) {
    const safeId = uuid(id);
    try {
      const value = mapJob(await http.post('/v1/jobs/' + safeId + '/' + name, undefined, context));
      if (value.id !== safeId) throw new AppError('acceptance_unknown', '操作結果未知。');
      return { kind: 'confirmed' as const, value };
    } catch (error) {
      if (error instanceof AppError && (error.code === 'acceptance_unknown' || error.code === 'unavailable'))
        return { kind: 'ambiguous' as const, intentId: safeId, reconciliationRequired: true as const };
      throw error;
    }
  }
  return {
    async listJobs(query, context) {
      const result = record(await http.get('/v1/jobs', { limit: query.limit, cursor: query.cursor, state: query.state, asset_id: query.assetId, revision: query.revision }, context));
      return { items: array(result.items).map(mapJob), nextCursor: nullableText(result.next_cursor), total: null };
    },
    async getJob(id, context) {
      const safeId = uuid(id);
      const value = mapJob(await http.get('/v1/jobs/' + safeId, undefined, context));
      if (value.id !== safeId || value.steps === null) return invalidResponse();
      return value;
    },
    async listFailures(id, query, context) {
      if (!Number.isSafeInteger(query.limit) || query.limit < 1 || query.limit > 200 || (query.after !== undefined && (!Number.isSafeInteger(query.after) || query.after < 0))) throw new AppError('validation', '無效的失敗紀錄分頁參數。');
      return mapFailurePage(await http.get('/v1/jobs/' + uuid(id) + '/failures', { limit: query.limit, after: query.after }, context));
    },
    requestRetry: (id, context) => action(id, 'retry', context),
    requestCancel: (id, context) => action(id, 'cancel', context),
    async getExecutionSnapshot(id, context) {
      const safeId = uuid(id);
      const v = record(await http.get('/v1/jobs/' + safeId + '/execution-snapshot', undefined, context));
      return {
        jobId: uuid(v.job_id),
        persisted: v.persisted === true,
        ...(typeof v.core_resource_id === 'number' ? { coreResourceId: v.core_resource_id } : {}),
        ...(typeof v.core_revision_id === 'number' ? { coreRevisionId: v.core_revision_id } : {}),
        ...(typeof v.snapshot_id === 'string' ? { snapshotId: v.snapshot_id } : {}),
        ...(typeof v.grant_jti === 'string' ? { grantJti: v.grant_jti } : {}),
        ...(typeof v.persisted_at === 'string' ? { persistedAt: v.persisted_at } : {}),
        ...(Array.isArray(v.credential_refs) ? { credentialRefs: v.credential_refs.map(String) } : {}),
      };
    },
    async redeemExecutionSnapshot(id, input, context) {
      const safeId = uuid(id);
      if (!Number.isSafeInteger(input.coreResourceId) || input.coreResourceId < 1 || !Number.isSafeInteger(input.coreRevisionId) || input.coreRevisionId < 1) {
        throw new AppError('validation', '無效的 Core 資源或修訂 ID。');
      }
      const body: Record<string, unknown> = {
        core_resource_id: input.coreResourceId,
        core_revision_id: input.coreRevisionId,
        ...(input.subjectToken ? { subject_token: input.subjectToken } : {}),
      };
      const v = record(await http.post('/v1/jobs/' + safeId + '/execution-snapshot', body, context));
      return {
        jobId: uuid(v.job_id),
        persisted: v.persisted === true,
        ...(typeof v.core_resource_id === 'number' ? { coreResourceId: v.core_resource_id } : {}),
        ...(typeof v.core_revision_id === 'number' ? { coreRevisionId: v.core_revision_id } : {}),
        ...(typeof v.snapshot_id === 'string' ? { snapshotId: v.snapshot_id } : {}),
        ...(typeof v.grant_jti === 'string' ? { grantJti: v.grant_jti } : {}),
        ...(typeof v.persisted_at === 'string' ? { persistedAt: v.persisted_at } : {}),
        ...(Array.isArray(v.credential_refs) ? { credentialRefs: v.credential_refs.map(String) } : {}),
      };
    },
  };
}
