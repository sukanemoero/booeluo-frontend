import { apiPath, record, responseError, type AuthTransportOptions } from './client.ts';

/** Submits a multipart media upload to Core's mandatory scan/decode gate. */
export async function submitCoreIngestion(
  file: Blob,
  filename: string,
  idempotencyKey: string,
  rating: string,
  auth: AuthTransportOptions = {},
): Promise<Record<string, unknown>> {
  const form = new FormData();
  form.append('file', file, filename);
  form.append('rating', rating);
  const headers: Record<string, string> = {
    'Idempotency-Key': idempotencyKey,
  };
  const csrf = auth.getCsrfToken?.();
  if (csrf) headers['X-CSRF-Token'] = csrf;
  const resp = await fetch(apiPath('/core/v1/ingestions'), {
    method: 'POST',
    credentials: auth.credentials ?? 'same-origin',
    headers,
    body: form,
  });
  const json = await resp.json().catch(() => undefined);
  if (!resp.ok) throw responseError(resp.status, json);
  return record(json);
}
