import { AppError, abortIfNeeded } from '../../core/errors.ts';
import type { RequestContext } from '../../core/contracts.ts';
export type Query = Readonly<Record<string, string | number | undefined>>;
export interface HttpClient {
  get(path: string, query?: Query, context?: RequestContext): Promise<unknown>;
}
export function invalidResponse(): never { throw new AppError('unavailable', '後端回應格式不符。'); }
export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalidResponse();
  return value as Record<string, unknown>;
}
export function array(value: unknown): unknown[] { if (!Array.isArray(value)) return invalidResponse(); return value; }
export function string(value: unknown): string { if (typeof value !== 'string') return invalidResponse(); return value; }
export function integer(value: unknown): number { if (typeof value !== 'number' || !Number.isSafeInteger(value)) return invalidResponse(); return value; }
export function bool(value: unknown): boolean { if (typeof value !== 'boolean') return invalidResponse(); return value; }
export function uuid(value: unknown): string {
  const id = string(value);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return invalidResponse();
  return id;
}
export function unsupported(): never { throw new AppError('unsupported', '目前版本不支援此操作。'); }
export function apiPath(path: string, query?: Query): string {
  if (!/^(?:\/v1\/[A-Za-z0-9/_-]+|\/health\/(?:live|ready))$/.test(path) || path.includes('//'))
    throw new AppError('validation', '無效的 API 路徑。');
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) if (value !== undefined) params.set(key, String(value));
  return path + (params.size ? '?' + params.toString() : '');
}
export function createHttpClient(): HttpClient {
  return { async get(path, query, context) {
    abortIfNeeded(context?.signal);
    let response: Response;
    try {
      response = await fetch(apiPath(path, query), { method: 'GET', credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: context?.signal ?? null, headers: { Accept: 'application/json' } });
    } catch {
      if (context?.signal?.aborted) throw new AppError('canceled', '請求已取消。');
      throw new AppError('offline', '無法連線至本機 API。', true);
    }
    if (!response.ok) {
      const status = response.status;
      const code = status === 401 ? 'unauthenticated' : status === 403 ? 'forbidden' : status === 404 ? 'not_found' : status === 409 ? 'conflict' : status === 429 ? 'rate_limited' : status === 504 ? 'timeout' : status >= 500 ? 'unavailable' : 'validation';
      throw new AppError(code, 'API 請求未完成（HTTP ' + status + '）。', status >= 500 || status === 429);
    }
    if (response.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/json') return invalidResponse();
    try { return await response.json() as unknown; }
    catch { return invalidResponse(); }
  } };
}
