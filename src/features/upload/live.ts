import type { HttpClient } from '../../infrastructure/http/client.ts';
import { array, integer, invalidResponse, record, string, uuid } from '../../infrastructure/http/client.ts';
import type { UploadTransport } from '../../infrastructure/http/upload.ts';
import { isUploadPlan, usesAI } from '../../core/upload-plans.ts';
import { AppError } from '../../core/errors.ts';
import type { UploadAPI, UploadReceipt } from './contract.ts';
export function mapReceipt(value: unknown): UploadReceipt {
  const r = record(value);
  const size = r.input != null && typeof r.input === 'object' && 'size_bytes' in r.input ? r.input.size_bytes : null;
  return {
    idempotencyKey: string(r.idempotency_key), jobId: uuid(r.job_id), assetId: uuid(r.asset_id), revision: integer(r.asset_revision),
    plan: string(r.plan_version), state: string(r.state), storageState: r.storage_state == null ? null : string(r.storage_state),
    externalTransfer: null,
    ...(typeof r.batch==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(r.batch)?{batchId:r.batch}:{}),
    originalFilename: r.original_filename == null ? null : string(r.original_filename),
    sizeBytes: typeof size === 'number' && Number.isSafeInteger(size) && size >= 0 ? size : null,
    exactReused: r.exact_reused === true,
    resolvedAssetId: r.resolved_asset_id == null ? null : uuid(r.resolved_asset_id),
    resolvedRevision: r.resolved_asset_revision == null ? null : integer(r.resolved_asset_revision),
  };
}
export function safeUploadFilename(name: string | undefined): string | undefined {
  return name && name!=='.' && name!=='..' && new TextEncoder().encode(name).length<=255 && !/[\p{Cc}\/\\]/u.test(name) ? name : undefined;
}
export function createLiveUploadAPI(http: HttpClient, transport: UploadTransport): UploadAPI {
  return {
    async submit(intent, onProgress, context) {
      if (!isUploadPlan(intent.plan)) throw new AppError('validation', '此處理方案不在安全清單內。');
      if (usesAI(intent.plan) && !intent.externalTransferApproved)
        throw new AppError('forbidden', 'AI 圖片外傳尚未核准。');
      if(intent.batchId!==undefined&&!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(intent.batchId))throw new AppError('validation','無效的 Batch ID。');
      const response = await transport.send('/v1/uploads',
        { filename: safeUploadFilename(intent.originalFilename), batch:intent.batchId, plan: intent.plan, external_transfer: usesAI(intent.plan) && intent.externalTransferApproved ? 'approve' : undefined, writeback: intent.writebackOptOut === true ? 'false' : undefined },
        intent.file, intent.contentType, intent.idempotencyKey, onProgress, context);
      try {
        const r = record(response); const asset = record(r.asset);
        const transfer = r.external_transfer;
        if (r.plan_version !== intent.plan || (typeof r.writeback_opt_out === 'boolean' && r.writeback_opt_out !== (intent.writebackOptOut === true))) return invalidResponse();
        // An explicit opt-out must not be considered confirmed by an older backend
        // that ignored the parameter. Recover using the durable job snapshot.
        if (intent.writebackOptOut === true && r.writeback_opt_out !== true) return invalidResponse();
        return {
          idempotencyKey: intent.idempotencyKey, jobId: uuid(r.id), assetId: uuid(asset.id), revision: integer(asset.revision),
          plan: string(r.plan_version), state: string(r.state), storageState: null,
          externalTransfer: transfer === 'approved' || transfer === 'failed' ? transfer : null,
          writebackOptOut: typeof r.writeback_opt_out === 'boolean' ? r.writeback_opt_out : null,
          writebackReason: typeof r.writeback_reason === 'string' && /^[a-z0-9_:-]{1,80}$/.test(r.writeback_reason) ? r.writeback_reason : null,
        };
      } catch { throw new AppError('acceptance_unknown', '受理回應無法驗證，請先查詢收據。'); }
    },
    async lookupReceipt(key, context) {
      const result = record(await http.get('/v1/uploads', { idempotency_key: key, limit: 1 }, context));
      const items = array(result.receipts).map(mapReceipt);
      if (items.length > 1 || items.some((r) => r.idempotencyKey !== key)) return invalidResponse();
      return items[0] ?? null;
    },
    async listReceipts(query, context) {
      const result = record(await http.get('/v1/uploads', { limit: query.limit, after: query.cursor }, context));
      return { items: array(result.receipts).map(mapReceipt), nextCursor: result.next_cursor == null ? null : string(result.next_cursor), total: null };
    },
  };
}
