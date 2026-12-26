import { AppError } from '../../core/errors.ts';
import { array, integer, record, string, type AuthTransportOptions, type HttpClient } from '../../infrastructure/http/client.ts';
import { submitCoreIngestion } from '../../infrastructure/http/core-upload.ts';
import type { UploadAPI, UploadReceipt } from './contract.ts';

function mapIngestionReceipt(raw: unknown): UploadReceipt {
  const r = record(raw);
  const id = string(r.ingestion_id);
  const postId = r.post_id == null ? '' : String(integer(r.post_id));
  return {
    idempotencyKey: id,
    jobId: postId || id,
    assetId: id,
    revision: 1,
    plan: 'core-direct-ingestion',
    state: string(r.status),
    storageState: string(r.status),
    externalTransfer: null,
    originalFilename: null,
    sizeBytes: typeof r.file_size === 'number' && Number.isSafeInteger(r.file_size) ? r.file_size : null,
    exactReused: false,
    resolvedAssetId: null,
    resolvedRevision: null,
  };
}

/** Integrated Core direct-ingestion upload adapter targeting /core/v1/ingestions. */
export function createCoreUploadAPI(http: HttpClient, auth: AuthTransportOptions = {}): UploadAPI {
  return {
    async submit(intent, onProgress) {
      onProgress?.({ sent: 0, total: intent.file.size });
      const r = await submitCoreIngestion(
        intent.file,
        intent.originalFilename ?? 'upload.bin',
        intent.idempotencyKey,
        'safe',
        auth,
      );
      onProgress?.({ sent: intent.file.size, total: intent.file.size });
      try {
        const ingId = string(r.ingestion_id);
        return {
          idempotencyKey: intent.idempotencyKey,
          jobId: String(integer(r.post_id)),
          assetId: ingId,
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
      const raw = record(await http.get('/core/v1/ingestions', undefined, context));
      const items = array(raw.items).map(mapIngestionReceipt);
      return items.find(i => i.idempotencyKey === key) ?? null;
    },
    async listReceipts(_query, context) {
      const raw = record(await http.get('/core/v1/ingestions', undefined, context));
      return { items: array(raw.items).map(mapIngestionReceipt), nextCursor: null, total: null };
    },
  };
}
