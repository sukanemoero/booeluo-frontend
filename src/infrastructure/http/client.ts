import { AppError, abortIfNeeded } from '../../core/errors.ts';
import type { RequestContext } from '../../core/contracts.ts';
export type Query = Readonly<Record<string, string | number | undefined>>;
export interface HttpClient {
  get(path: string, query?: Query, context?: RequestContext): Promise<unknown>;
}
export interface MutationClient {
  post(path: string, body?: unknown, context?: RequestContext): Promise<unknown>;
}
export type JsonClient = HttpClient & MutationClient;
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
export function responseError(status: number): AppError {
  const code = status === 401 ? 'unauthenticated' : status === 403 ? 'forbidden' : status === 404 ? 'not_found' : status === 409 ? 'conflict' : status === 429 ? 'rate_limited' : status === 504 ? 'timeout' : status >= 500 ? 'unavailable' : 'validation';
  return new AppError(code, 'API 請求未完成（HTTP ' + status + '）。', status >= 500 || status === 429);
}
export function createHttpClient(request: typeof fetch = fetch): JsonClient {
  async function call(method: 'GET' | 'POST', path: string, query: Query | undefined, body: unknown, context?: RequestContext): Promise<unknown> {
    abortIfNeeded(context?.signal);
    const url = apiPath(path, query);
    const headers: Record<string, string> = { Accept: 'application/json' };
    const payload = body === undefined ? undefined : JSON.stringify(body);
    if (payload !== undefined) headers['Content-Type'] = 'application/json';
    let response: Response;
    try {
      response = await request(url, { method, credentials: 'omit', cache: 'no-store', redirect: 'error', signal: context?.signal ?? null, headers, ...(payload === undefined ? {} : { body: payload }) });
    } catch {
      if (method === 'POST') throw new AppError('acceptance_unknown', '操作結果未知，請先確認後端狀態。');
      if (context?.signal?.aborted) throw new AppError('canceled', '請求已取消。');
      throw new AppError('offline', '無法連線至本機 API。', true);
    }
    if (!response.ok) {
      if (method === 'POST' && response.status >= 500) throw new AppError('acceptance_unknown', '操作結果未知，請先確認後端狀態。');
      throw responseError(response.status);
    }
    if (response.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/json') {
      if (method === 'POST') throw new AppError('acceptance_unknown', '操作結果未知。');
      return invalidResponse();
    }
    try { return await response.json() as unknown; }
    catch {
      if (method === 'POST') throw new AppError('acceptance_unknown', '操作結果未知。');
      return invalidResponse();
    }
  }
  return {
    get: (path, query, context) => call('GET', path, query, undefined, context),
    post: (path, body, context) => call('POST', path, undefined, body, context),
  };
}
