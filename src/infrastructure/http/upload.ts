import type { RequestContext } from '../../core/contracts.ts';
import { AppError, abortIfNeeded } from '../../core/errors.ts';
import { apiPath, responseError, type AuthTransportOptions } from './client.ts';
import type { Query } from './client.ts';
export type UploadProgress = Readonly<{ sent: number; total: number | null }>;
export interface UploadTransport {
  send(path: string, query: Query, file: Blob, contentType: 'image/png' | 'image/jpeg', idempotencyKey: string, onProgress: (value: UploadProgress) => void, context?: RequestContext): Promise<unknown>;
}
/** No preview, byte inspection or persistence: XHR sends only the selected Blob. */
export function createUploadTransport(auth: AuthTransportOptions = {}): UploadTransport {
  return { send(path, query, file, contentType, key, onProgress, context) {
    abortIfNeeded(context?.signal);
    const url = apiPath(path, query);
    return new Promise<unknown>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const abort = () => xhr.abort();
      const cleanup = () => context?.signal?.removeEventListener('abort', abort);
      const unknown = () => { cleanup(); reject(new AppError('acceptance_unknown', '上傳結果未知，請先查詢收據。')); };
      xhr.open('POST', url);
      xhr.withCredentials = auth.credentials === 'same-origin';
      xhr.timeout = 180000;
      xhr.setRequestHeader('Content-Type', contentType);
      xhr.setRequestHeader('Idempotency-Key', key);
      xhr.setRequestHeader('Accept', 'application/json');
      if (auth.credentials === 'same-origin') {
        const csrf = auth.getCsrfToken?.();
        if (csrf) xhr.setRequestHeader('X-CSRF-Token', csrf);
      }
      xhr.upload.onprogress = (event) => onProgress({ sent: event.loaded, total: event.lengthComputable ? event.total : null });
      xhr.onerror = unknown; xhr.ontimeout = unknown; xhr.onabort = unknown;
      xhr.onload = () => {
        cleanup();
        if (xhr.status !== 200 && xhr.status !== 202) {
          if (xhr.status === 0) return unknown();
          let payload: unknown;
          try { if (xhr.getResponseHeader('Content-Type')?.split(';')[0]?.trim() === 'application/json' && xhr.responseText.length <= 8192) payload = JSON.parse(xhr.responseText); } catch { /* Status still applies. */ }
          reject(responseError(xhr.status, payload, xhr.status >= 500)); return;
        }
        if (xhr.getResponseHeader('Content-Type')?.split(';')[0]?.trim() !== 'application/json') return unknown();
        try { resolve(JSON.parse(xhr.responseText) as unknown); } catch { unknown(); }
      };
      context?.signal?.addEventListener('abort', abort, { once: true });
      try { xhr.send(file); } catch { unknown(); }
    });
  } };
}
