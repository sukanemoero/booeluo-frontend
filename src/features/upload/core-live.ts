import { AppError } from '../../core/errors.ts';
import { storagePlan } from '../../core/upload-plans.ts';
import { array, integer, record, string, type AuthTransportOptions, type HttpClient } from '../../infrastructure/http/client.ts';
import { submitCoreIngestion } from '../../infrastructure/http/core-upload.ts';
import type { UploadAPI, UploadReceipt } from './contract.ts';

function mapIngestionReceipt(raw: unknown): UploadReceipt {
  const r = record(raw);
  const id = string(r.ingestion_id);
  if (!id) throw new AppError('acceptance_unknown', '缺少 Core 收據識別碼。');
  const callerKey = typeof r.idempotency_key === 'string' && r.idempotency_key.length > 0 ? r.idempotency_key : id;
  const postId = r.post_id == null ? null : String(integer(r.post_id));
  if (r.status === 'published' && (!postId || Number(postId) < 1)) {
    throw new AppError('acceptance_unknown', 'Core 已發布收據缺少有效圖片識別碼。');
  }
  return {
    ingestionId: id,
    idempotencyKey: callerKey,
    // Keep Backend processing Job UUID distinct from Core ingestion/post IDs (C10).
    jobId: typeof r.backend_job_id === 'string' && r.backend_job_id.length > 0 ? r.backend_job_id : '',
    assetId: postId ?? id,
    revision: integer(r.revision ?? 1),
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
export function createCoreUploadAPI(http: HttpClient, auth: AuthTransportOptions = {}, admissionDisabled = () => false): UploadAPI {
  return {
    admission: 'core-storage-only',
    admissionDisabled,
    async submit(intent, onProgress, context) {
      if (admissionDisabled()) throw new AppError('unsupported', '此部署已關閉 Core 直接上傳，檔案未送出。');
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
        context?.signal,
      );
      onProgress?.({ sent: intent.file.size, total: intent.file.size });
      try {
        const receipt = mapIngestionReceipt(r);
        if (r.idempotency_key !== intent.idempotencyKey || receipt.state !== 'published') {
          throw new AppError('acceptance_unknown', '請先查詢原始收據。');
        }
        return receipt;
      } catch {
        throw new AppError('acceptance_unknown', 'Core 上傳回應無法驗證，請先查詢收據。');
      }
    },
    async lookupReceipt(key, context) {
      const raw = record(await http.get('/core/v1/ingestions', { idempotency_key: key }, context));
      // Only an exact, published receipt completes an uncertain upload.
      const rows = array(raw.items);
      if (rows.length !== 1 || record(rows[0]).idempotency_key !== key) return null;
      const matched = mapIngestionReceipt(rows[0]);
      return matched?.state === 'published' && matched.resolvedAssetId !== null ? matched : null;
    },
    async listReceipts(query, context) {
      const limit = Math.min(Math.max(query.limit, 1), 50);
      // Keep the default request compatible with older gateways.
      const params = query.cursor || limit !== 50 ? { limit, before: query.cursor } : undefined;
      const raw = record(await http.get('/core/v1/ingestions', params, context));
      const nextCursor = raw.next == null ? null : string(raw.next);
      if (nextCursor && (nextCursor === query.cursor || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(nextCursor))) {
        throw new AppError('unavailable', '收據分頁資料無效，請重新整理。');
      }
      return { items: array(raw.items).map(mapIngestionReceipt), nextCursor, total: null };
    },
  };
}
