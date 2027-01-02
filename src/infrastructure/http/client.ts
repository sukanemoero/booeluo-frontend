import { AppError, abortIfNeeded } from '../../core/errors.ts';
import type { RequestContext } from '../../core/contracts.ts';
export type Query = Readonly<Record<string, string | number | undefined>>;
export interface HttpClient {
  get(path: string, query?: Query, context?: RequestContext): Promise<unknown>;
}
export type MutationOptions = Readonly<{ query?: Query; idempotencyKey?: string }>;
export interface MutationClient {
  post(path: string, body?: unknown, context?: RequestContext, options?: MutationOptions): Promise<unknown>;
}
export type JsonClient = HttpClient & MutationClient;
/** These transports grant no gateway route or administrator privileges. */
export type WritableJsonClient = JsonClient & {
  patch(path: string, body: unknown, context?: RequestContext, options?: MutationOptions): Promise<unknown>;
  delete(path: string, context?: RequestContext, options?: MutationOptions): Promise<unknown>;
};
export type ManagedJsonClient = WritableJsonClient & {
  put(path:string,body:unknown,context?:RequestContext,options?:MutationOptions):Promise<unknown>;
};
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
let runtimeNamespace: string | null = null;
/** Bound once per document. Never rebind existing requests to another server. */
export function bindRuntimeNamespace(id: string | undefined): void {
  const prefix = id === undefined ? '' : '/connection-runtime/' + id;
  if (id !== undefined && !/^[0-9a-f]{32}$/.test(id)) throw new Error('Invalid runtime namespace.');
  if (runtimeNamespace !== null && runtimeNamespace !== prefix) throw new Error('Runtime changed; reload the document.');
  runtimeNamespace = prefix;
}
export type AuthTransportOptions = Readonly<{
  credentials?: 'omit' | 'same-origin';
  getCsrfToken?: () => string | null;
  onUnauthorized?: () => void;
}>;
export function apiPath(path: string, query?: Query): string {
  if (!/^(?:\/v1\/[A-Za-z0-9/._-]+|\/core\/v1\/[A-Za-z0-9/._-]+|\/auth\/(?:session|logout|refresh)|\/health\/(?:live|ready))$/.test(path) || path.includes('//') || path.split('/').some(s=>s==='.'||s==='..'))
    throw new AppError('validation', '無效的 API 路徑。');
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) if (value !== undefined) params.set(key, String(value));
  return (runtimeNamespace ?? '') + path + (params.size ? '?' + params.toString() : '');
}
const backendMessages: Readonly<Record<string, string>> = Object.freeze({
  plan_unavailable: '後端未開放此處理方案。請重新查詢可用方案。',
  invalid_upload_plan: '此處理方案不在前端安全清單內。',
  transfer_not_approved: '尚未核准圖片或衍生資料外傳。',
  core_profile_required: '請選擇 Core Profile；舊版全域 Profile 不會用於整合模式。',
  insufficient_assurance: '此操作需要較高的身分驗證等級，請重新登入並完成驗證。',
  profile_incompatible: '選定 Profile 的能力、模型價格、憑證或部署政策不相容。',
  profile_admission_blocked: '圖片前置資料或管理員預算帳戶尚未備妥。',
  native_vector_missing: '此圖片沒有選定 Profile 修訂與角色的最新向量，請先完成對應分析或向量工作。',
  execution_snapshot_conflict: 'Profile 修訂或使用授權已變更，請重新查證。',
  idempotency_conflict: '此識別碼已用於不同的請求；請先查閱原受理紀錄。',
  budget_exhausted: 'AI 預算或請求額度已達限制。',
  budget_unavailable: '暫時無法確認 AI 預算。',
  incompatible_space: '查詢 Profile 與向量空間不相容。',
  input_invalidated: '輸入已失效，不能直接重試。',
  job_not_retryable: '此任務目前不能重試。',
  job_finished: '任務已結束。',
  connection_runtime_changed: '連線工作區已變更；請先保存本機資料並確認原伺服器的收據，再重新載入。舊請求不會轉送至新伺服器。',
  connection_writes_in_progress: '仍有進行中的寫入或連線探測，暫不能套用。',
  connection_reconciliation_required: '存在結果未知的寫入，請先在原伺服器確認結果。',
  connection_revision_conflict: '連線設定已變更，請重新讀取。',
  reconcile_required: '請先確認外部儲存狀態，不要直接重送。',
  credential_policy_denied: 'OpenBao 拒絕憑證操作。請管理員確認此 Connection 路徑的 workload 政策。',
  credential_not_found: '此連線尚無可查詢的憑證版本。',
  credential_metadata_unavailable: '目前無法確認憑證版本，請檢查 Security 服務。',
  credential_version_conflict: '憑證版本已更新（CAS 衝突），請先重新整理版本再重試。',
  core_token_expired: 'Core 授權已過期，請重新登入或更新工作階段。',
  credential_broker_unavailable: '憑證寫入服務尚未就緒。',
  credential_write_failed: '憑證寫入結果未確認，請先查詢版本再決定是否重送。',
  credential_revoke_failed: '無法確認憑證撤銷結果，請先查詢版本。',
  core_token_unavailable: 'Core 授權已過期或無法更新，請重新登入。',
  core_token_invalid: 'Core 授權驗證失敗，請重新登入。',
  resource_binding_required: '憑證請求缺少 Core 資源授權。',
  resource_permission_denied: '目前帳號無權管理此 Connection 的憑證。',
  invalid_core_resource_id: '憑證請求缺少有效的 Connection ID。',
  core_authz_unavailable: 'Core 資源授權服務暫時無法確認權限。',
  admin_writes_disabled: '本機管理寫入未啟用。請檢查 Gateway 啟動設定。',
  gateway_credential_unavailable: '本機 Gateway 尚未配置此操作所需的憑證。',
  security_unavailable: '身分驗證服務（Security）目前無法連線，無法啟動新登入或更新工作階段。',
  auth_not_configured: '目前部署尚未設定 OIDC 身分驗證服務。',
  csrf_invalid: '工作階段安全驗證（CSRF）失敗，請重新整理工作階段後再試。',
  session_expired: '工作階段已過期或失效，請重新登入。',
  core_not_configured: '目前部署尚未設定 Core 服務端點。',
  backend_not_configured: '目前部署尚未設定 Backend 服務端點。',
  backend_token_unavailable: '目前工作階段缺少有效的 Backend 存取憑證。',
  backend_audience_unavailable: 'Backend 專屬憑證契約尚未定案，BFF 不會將 Core 憑證轉送至 Backend。',
  core_bearer_write_not_supported: '目前 Core OpenAPI 1.1.0 尚未支援以 Bearer 憑證寫入 Registry，請參閱服務契約提案。',
  resource_in_use: '資源仍被使用。請先改綁相依資源並啟用新版，再重新查證。',
  stale_generation: '設定已在其他分頁更新，請重新讀取後再修改。',
  insufficient_scope: '目前工作階段缺少此操作所需的權限範圍（scope）。',
  step_up_required: '此操作需要完成二次驗證（aal2）才能繼續。',
  invalid_request: '送出的欄位或設定不符合規範，請檢查表單欄位與相依修訂後重試。',
  invalid_ca_pem: '自訂 CA PEM 憑證格式無效，請確認檔案內容。',
  invalid_client_keypair: '用戶端憑證與私鑰不匹配或格式無效。',
  partial_mtls_pair: 'Client Certificate 與 Client Private Key 必須成對提供。',
});
/** Only retain bounded machine codes and request UUIDs. Never render the wire message. */
export function responseError(status: number, payload?: unknown, ambiguous = false): AppError {
  let backendCode: string | null = null;
  let requestId: string | null = null;
  const fieldErrors: { path: string; message: string }[] = [];
  try {
    const raw = record(payload).error;
    // Support the old credential API envelope during a rolling upgrade.
    if (typeof raw === 'string') {
      if (/^[a-z][a-z0-9_]{0,79}$/.test(raw) && Object.hasOwn(backendMessages, raw)) backendCode = raw;
    } else {
      const e = record(raw);
      if (typeof e.code === 'string' && /^[a-z][a-z0-9_]{0,79}$/.test(e.code)) backendCode = e.code;
      if (typeof e.request_id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(e.request_id)) requestId = e.request_id;
      if (Array.isArray(e.fields)) {
        for (const item of e.fields.slice(0, 12)) {
          if (item && typeof item === 'object' && !Array.isArray(item)) {
            const f = item as Record<string, unknown>;
            if (typeof f.path === 'string' && /^\/?[A-Za-z0-9_./-]{1,80}$/.test(f.path)) {
              const fcode = typeof f.code === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(f.code) ? f.code : 'invalid';
              fieldErrors.push({ path: f.path, message: fcode });
            }
          }
        }
      }
    }
  } catch { /* An absent/malformed error envelope must not mask HTTP status. */ }
  const code = ambiguous ? 'acceptance_unknown' : status === 401 ? 'unauthenticated' : status === 403 ? 'forbidden' : status === 404 ? 'not_found' : status === 409 ? 'conflict' : status === 429 ? 'rate_limited' : status === 504 ? 'timeout' : status >= 500 ? 'unavailable' : 'validation';
  const known = backendCode && Object.hasOwn(backendMessages, backendCode) ? backendMessages[backendCode] : undefined;
  const fallbackByStatus =
    status === 401 ? '請先確認登入狀態，若工作階段已過期請重新登入。'
      : status === 403 ? '服務拒絕這次操作。請確認帳號權限或部署政策限制。'
        : status === 409 ? '資源狀態或版本發生衝突（409），請重新讀取最新狀態並比對後再試。'
          : status === 422 ? '送出的欄位或設定不符合規範，請檢查欄位內容後重試。'
            : status === 429 ? '請求過於頻繁（429），請稍後再試。'
              : status === 504 ? '請求逾時，請先確認結果後再試。'
                : status >= 500 ? '服務暫時無法完成請求（HTTP ' + status + '），請稍後再試。'
                  : 'API 請求未完成（HTTP ' + status + '）。';
  const message = ambiguous ? '操作結果未知，請先確認後端狀態。' : known ?? fallbackByStatus;
  return new AppError(
    code,
    message + (backendCode ? ` [${backendCode}]` : '') + (requestId ? ` Request ${requestId}` : ''),
    !ambiguous && (status >= 500 || status === 429),
    backendCode,
    requestId,
    status,
    fieldErrors,
  );
}
/** The gateway/backend only emits JSON errors; read at most 8 KiB. */
async function errorPayload(response: Response): Promise<unknown> {
  if (response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json' || !response.body) return undefined;
  const reader = response.body.getReader(); const decoder = new TextDecoder();
  let size = 0, text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 8192) return undefined;
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode()) as unknown;
  } catch { return undefined; }
  finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
export function createHttpClient(request: typeof fetch = fetch, auth: AuthTransportOptions = {}): ManagedJsonClient {
  const credentials = auth.credentials ?? 'omit';
  async function call(method: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT', path: string, query: Query | undefined, body: unknown, context?: RequestContext, idempotencyKey?: string): Promise<unknown> {
    abortIfNeeded(context?.signal);
    const url = apiPath(path, query);
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (method !== 'GET' && credentials === 'same-origin') {
      const csrf = auth.getCsrfToken?.();
      if (csrf) headers['X-CSRF-Token'] = csrf;
    }
    if (idempotencyKey !== undefined) {
      if (!/^[A-Za-z0-9._-]{1,128}$/.test(idempotencyKey)) throw new AppError('validation', '無效的 Idempotency-Key。');
      headers['Idempotency-Key'] = idempotencyKey;
    }
    const payload = body === undefined ? undefined : JSON.stringify(body);
    if (payload !== undefined) headers['Content-Type'] = 'application/json';
    let response: Response;
    try {
      response = await request(url, { method, credentials, cache: 'no-store', redirect: 'error', signal: context?.signal ?? null, headers, ...(payload === undefined ? {} : { body: payload }) });
    } catch {
      if (method !== 'GET') throw new AppError('acceptance_unknown', '操作結果未知，請先確認後端狀態。');
      if (context?.signal?.aborted) throw new AppError('canceled', '請求已取消。');
      throw new AppError('offline', '無法連線至本機 API。', true);
    }
    if (!response.ok) {
      if (response.status === 401 && !path.startsWith('/auth/')) {
        auth.onUnauthorized?.();
      }
      throw responseError(response.status, await errorPayload(response), method !== 'GET' && response.status >= 500);
    }
    if(response.status===204&&method==='DELETE'&&/^\/v1\/ai\/(connections|models|profiles|strategies)\/[a-z0-9._-]+$/.test(path))return null;
    if (response.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/json') {
      if (method !== 'GET') throw new AppError('acceptance_unknown', '操作結果未知。');
      return invalidResponse();
    }
    try { return await response.json() as unknown; }
    catch {
      if (method !== 'GET') throw new AppError('acceptance_unknown', '操作結果未知。');
      return invalidResponse();
    }
  }
  return {
    get: (path, query, context) => call('GET', path, query, undefined, context),
    post: (path, body, context, options) => call('POST', path, options?.query, body, context, options?.idempotencyKey),
    patch: (path, body, context, options) => call('PATCH', path, options?.query, body, context, options?.idempotencyKey),
    put: (path, body, context, options) => call('PUT', path, options?.query, body, context, options?.idempotencyKey),
    delete: (path, context, options) => call('DELETE', path, options?.query, undefined, context, options?.idempotencyKey),
  };
}
