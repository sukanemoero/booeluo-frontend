import { offline } from '../../core/errors.ts';
import type { UploadAPI } from './contract.ts';
export function createOfflineUploadAPI(): UploadAPI {
  return {
    submit: (_intent, _onProgress, context) => offline(context?.signal),
    lookupReceipt: (_key, context) => offline(context?.signal),
    listReceipts: (_query, context) => offline(context?.signal),
    requestRetry: (_id, context) => offline(context?.signal),
    requestCancel: (_id, context) => offline(context?.signal),
  };
}
