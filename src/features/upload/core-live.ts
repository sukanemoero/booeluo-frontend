import { AppError } from '../../core/errors.ts';
import { storagePlan } from '../../core/upload-plans.ts';
import { array, integer, record, string, type AuthTransportOptions, type HttpClient } from '../../infrastructure/http/client.ts';
import { submitCoreIngestion } from '../../infrastructure/http/core-upload.ts';
import type { UploadAPI, UploadReceipt } from './contract.ts';

function mapIngestionReceipt(raw: unknown): UploadReceipt {
  const r = record(raw);
  const id = string(r.ingestion_id);
  const callerKey = typeof r.idempotency_key === 'string' && r.idempotency_key.length > 0 ? r.idempotency_key : id;
  const postId = r.post_id == null ? null : String(integer(r.post_id));
  return {
    idempotencyKey: callerKey,
    // Keep Backend processing Job UUID distinct from Core ingestion/post IDs (C10).
    jobId: typeof r.backend_job_id === 'string' && r.backend_job_id.length > 0 ? r.backend_job_id : '',
    assetId: postId ?? id,
    revision: 1,
    plan: 'core-direct-ingestion',
    state: string(r.status),
    storageState: string(r.status),
    externalTransfer: null,
    originalFilename: null,
    sizeBytes: typeof r.file_size === 'number' && Number.isSafeInteger(r.file_size) ? r.file_size : null,
    exactReused: false,
    resolvedAssetId: postId,
    resolvedRevision: postId ? 1 : null,
  };
}

/** Integrated Core direct-ingestion upload adapter targeting /core/v1/ingestions. */
export function createCoreUploadAPI(http: HttpClient, auth: AuthTransportOptions = {}): UploadAPI {
  return {
    admission: 'core-storage-only',
    async submit(intent, onProgress) {
      // Never silently accept an AI plan as a storage-only upload.
      if (intent.plan !== storagePlan || intent.externalTransferApproved || intent.writebackOptOut) {
        throw new AppError('unsupported', 'Core 直連上傳尚未提供 AI 工作建立；請重新選擇僅儲存方案。');
      }
      onProgress?.({ sent: 0, total: intent.file.size });
      const selectedRating = (intent as { rating?: string }).rating ?? 'safe';
      const r = await submitCoreIngestion(
        intent.file,
        intent.originalFilename ?? 'upload.bin',
        intent.idempotencyKey,
        selectedRating,
        auth,
      );
      onProgress?.({ sent: intent.file.size, total: intent.file.size });
      try {
        const ingId = string(r.ingestion_id);
        const postId = r.post_id == null ? null : String(integer(r.post_id));
        return {
          idempotencyKey: intent.idempotencyKey,
          jobId: typeof r.backend_job_id === 'string' && r.backend_job_id.length > 0 ? r.backend_job_id : '',
          assetId: postId ?? ingId,
          revision: integer(r.revision ?? 1),
          plan: 'core-direct-ingestion',
          state: string(r.status),
          storageState: string(r.status),
          externalTransfer: null,
          writebackOptOut: null,
          writebackReason: null,
        };
      } catch {
        throw new AppError('acceptance_unknown', 'Core 上傳回應無法驗證，請先查詢收據。');
      }
    },
    async lookupReceipt(key, context) {
      const raw = record(await http.get('/core/v1/ingestions', { idempotency_key: key }, context));
      // Only an exact, published receipt completes an uncertain upload.
      // A staged operation can be resumed with the original idempotency key;
      // cancellation still never resends the bytes.
      const matched = array(raw.items).map(mapIngestionReceipt).find(i => i.idempotencyKey === key);
      return matched?.state === 'published' && matched.resolvedAssetId !== null ? matched : null;
    },
    async listReceipts(_query, context) {
      const raw = record(await http.get('/core/v1/ingestions', undefined, context));
      return { items: array(raw.items).map(mapIngestionReceipt), nextCursor: null, total: null };
    },
  };
}
