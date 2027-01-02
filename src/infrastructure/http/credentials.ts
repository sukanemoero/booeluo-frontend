import { AppError } from '../../core/errors.ts';
import { apiPath, array, bool, integer, invalidResponse, record, responseError, string, type AuthTransportOptions } from './client.ts';

export type CredentialUploadInput = Readonly<{
  name: string;
  resourceId: number;
  apiKey?: string;
  customCaPem?: string;
  clientCertPem?: string;
  clientKeyPem?: string;
  replaceBundle?: boolean;
  expectedVersion?: number;
  operationId?: string;
}>;

export type CredentialUploadResult = Readonly<{
  credentialRef: string;
  credentialVersion: number;
  hasApiKey: boolean;
  hasCustomCa: boolean;
  hasClientMtls: boolean;
  operationId?: string | null;
}>;

export type CredentialVersionMetadata = Readonly<{
  version: number;
  createdTime: string | null;
  destroyed: boolean;
  deleted: boolean;
}>;

export type CredentialMetadata = Readonly<{
  credentialRef: string;
  currentVersion: number;
  createdTime: string | null;
  updatedTime: string | null;
  versions: readonly CredentialVersionMetadata[];
}>;

export interface CredentialsAPI {
  upload(input: CredentialUploadInput): Promise<CredentialUploadResult>;
  getMetadata(name: string, resourceId: number, opts?: { signal?: AbortSignal }): Promise<CredentialMetadata | null>;
  revoke(name: string, resourceId: number, version: number): Promise<void>;
}

const VALID_CRED_NAME = /^[a-zA-Z0-9_-]{1,96}$/;

function assertValidName(name: string): void {
  if (!VALID_CRED_NAME.test(name)) {
    throw new AppError('validation', '無效的憑證名稱格式。');
  }
}

async function readBoundedJson(response: Response): Promise<unknown> {
  if (response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json' || !response.body) return undefined;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 8192) return undefined;
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode()) as unknown;
  } catch {
    return undefined;
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

/** Write-only OpenBao credential/TLS uploader and non-secret metadata reader
 * through the authenticated BFF. Secret bytes are never logged, persisted, or
 * echoed back. Responses are validated strictly and fail closed on mismatch. */
export function createCredentialsAPI(auth: AuthTransportOptions = {}): CredentialsAPI {
  const buildHeaders = (resourceId: number, withJson: boolean): Record<string, string> => {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'X-Core-Resource-Id': String(resourceId),
    };
    if (withJson) headers['Content-Type'] = 'application/json';
    const csrf = auth.getCsrfToken?.();
    if (csrf) headers['X-CSRF-Token'] = csrf;
    return headers;
  };
  return {
    async upload(input) {
      assertValidName(input.name);
      const body: Record<string, unknown> = {};
      if (input.apiKey?.trim()) body.api_key = input.apiKey.trim();
      if (input.customCaPem?.trim()) body.custom_ca_pem = input.customCaPem.trim();
      if (input.clientCertPem?.trim()) body.client_cert_pem = input.clientCertPem.trim();
      if (input.clientKeyPem?.trim()) body.client_key_pem = input.clientKeyPem.trim();
      if (input.replaceBundle) body.replace_bundle = true;
      if (input.expectedVersion !== undefined) body.expected_version = input.expectedVersion;
      if (input.operationId) body.operation_id = input.operationId;
      let resp: Response;
      try {
        resp = await fetch(apiPath(`/v1/credentials/${input.name}`), {
          method: 'POST',
          credentials: auth.credentials ?? 'same-origin',
          cache: 'no-store',
          redirect: 'error',
          headers: buildHeaders(input.resourceId, true),
          body: JSON.stringify(body),
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'TimeoutError') {
          throw new AppError('timeout', '憑證上傳逾時，結果未確認，請先查詢版本再決定是否重試。');
        }
        throw new AppError('acceptance_unknown', '憑證上傳結果未知，請先查詢版本再決定是否重試。');
      }
      if (!resp.ok) {
        if (resp.status === 401) auth.onUnauthorized?.();
        const json = await readBoundedJson(resp);
        const err = responseError(resp.status, json, resp.status >= 500);
        throw Object.assign(err, { status: resp.status });
      }
      const json = await readBoundedJson(resp);
      if (json === undefined) {
        throw new AppError('acceptance_unknown', '憑證上傳回應格式未確認，請先查詢版本。');
      }
      const r = record(json);
      const expectedRef = `security:${input.name}`;
      const credentialRef = string(r.credential_ref);
      const credentialVersion = integer(r.credential_version);
      if (credentialRef !== expectedRef || credentialVersion < 1) {
        return invalidResponse();
      }
      const hasApiKey = bool(r.has_api_key);
      const hasCustomCa = bool(r.has_custom_ca);
      const hasClientMtls = bool(r.has_client_mtls);
      const operationId = typeof r.operation_id === 'string' && r.operation_id.length > 0 ? r.operation_id : null;
      return Object.freeze({
        credentialRef,
        credentialVersion,
        hasApiKey,
        hasCustomCa,
        hasClientMtls,
        operationId,
      });
    },
    async getMetadata(name, resourceId, opts) {
      assertValidName(name);
      let resp: Response;
      try {
        resp = await fetch(apiPath(`/v1/credentials/${name}/metadata`), {
          method: 'GET',
          credentials: auth.credentials ?? 'same-origin',
          cache: 'no-store',
          redirect: 'error',
          headers: buildHeaders(resourceId, false),
          ...(opts?.signal ? { signal: opts.signal } : {}),
        });
      } catch (err) {
        if (opts?.signal?.aborted) throw err;
        throw new AppError('offline', '無法連線至憑證查詢服務。', true);
      }
      if (resp.status === 404) return null;
      if (!resp.ok) {
        if (resp.status === 401) auth.onUnauthorized?.();
        const json = await readBoundedJson(resp);
        const err = responseError(resp.status, json);
        throw Object.assign(err, { status: resp.status });
      }
      const json = await readBoundedJson(resp);
      const r = record(json);
      const expectedRef = `security:${name}`;
      const credentialRef = string(r.credential_ref);
      const currentVersion = integer(r.current_version);
      if (credentialRef !== expectedRef || currentVersion < 0) {
        return invalidResponse();
      }
      const rawVersions = r.versions === null || r.versions === undefined ? [] : array(r.versions);
      const versions: CredentialVersionMetadata[] = rawVersions.map(entry => {
        const v = record(entry);
        const version = integer(v.version);
        if (version < 1) return invalidResponse();
        return Object.freeze({
          version,
          createdTime: typeof v.created_time === 'string' && v.created_time.length > 0 ? v.created_time : null,
          destroyed: bool(v.destroyed),
          deleted: bool(v.deleted),
        });
      });
      return Object.freeze({
        credentialRef,
        currentVersion,
        createdTime: typeof r.created_time === 'string' && r.created_time.length > 0 ? r.created_time : null,
        updatedTime: typeof r.updated_time === 'string' && r.updated_time.length > 0 ? r.updated_time : null,
        versions: Object.freeze(versions),
      });
    },
    async revoke(name, resourceId, version) {
      assertValidName(name);
      if (!Number.isInteger(version) || version < 1) {
        throw new AppError('validation', '無效的憑證版本。');
      }
      let resp: Response;
      try {
        resp = await fetch(apiPath(`/v1/credentials/${name}/revoke`), {
          method: 'POST',
          credentials: auth.credentials ?? 'same-origin',
          cache: 'no-store',
          redirect: 'error',
          headers: buildHeaders(resourceId, true),
          body: JSON.stringify({ version }),
        });
      } catch {
        throw new AppError('acceptance_unknown', '憑證撤銷結果未知，請先查詢版本。');
      }
      if (!resp.ok) {
        if (resp.status === 401) auth.onUnauthorized?.();
        const json = await readBoundedJson(resp);
        const err = responseError(resp.status, json, resp.status >= 500);
        throw Object.assign(err, { status: resp.status });
      }
    },
  };
}
