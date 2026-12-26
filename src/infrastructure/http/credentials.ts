import { apiPath, array, bool, integer, invalidResponse, record, responseError, string, type AuthTransportOptions } from './client.ts';

export type CredentialUploadInput = Readonly<{
  name: string;
  resourceId: number;
  apiKey?: string;
  customCaPem?: string;
  clientCertPem?: string;
  clientKeyPem?: string;
}>;

export type CredentialUploadResult = Readonly<{
  credentialRef: string;
  credentialVersion: number;
  hasApiKey: boolean;
  hasCustomCa: boolean;
  hasClientMtls: boolean;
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

const VALID_CRED_NAME = /^[a-zA-Z0-9_-]{1,64}$/;

function assertValidName(name: string): void {
  if (!VALID_CRED_NAME.test(name)) {
    throw new Error('Invalid credential name.');
  }
}

/** Write-only OpenBao credential/TLS uploader and non-secret metadata reader
 * through the authenticated BFF. Secret bytes are never logged, persisted, or
 * echoed back. Responses are validated strictly and fail closed on mismatch. */
export function createCredentialsAPI(auth: AuthTransportOptions = {}): CredentialsAPI {
  const buildHeaders = (resourceId: number, withJson: boolean): Record<string, string> => {
    const headers: Record<string, string> = {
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
      const body: Record<string, string> = {};
      if (input.apiKey?.trim()) body.api_key = input.apiKey.trim();
      if (input.customCaPem?.trim()) body.custom_ca_pem = input.customCaPem.trim();
      if (input.clientCertPem?.trim()) body.client_cert_pem = input.clientCertPem.trim();
      if (input.clientKeyPem?.trim()) body.client_key_pem = input.clientKeyPem.trim();
      const resp = await fetch(apiPath(`/v1/credentials/${input.name}`), {
        method: 'POST',
        credentials: auth.credentials ?? 'same-origin',
        headers: buildHeaders(input.resourceId, true),
        body: JSON.stringify(body),
      });
      const json = await resp.json().catch(() => undefined);
      if (!resp.ok) {
        const err = responseError(resp.status, json);
        throw Object.assign(err, { status: resp.status });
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
      return Object.freeze({
        credentialRef,
        credentialVersion,
        hasApiKey,
        hasCustomCa,
        hasClientMtls,
      });
    },
    async getMetadata(name, resourceId, opts) {
      assertValidName(name);
      const resp = await fetch(apiPath(`/v1/credentials/${name}/metadata`), {
        method: 'GET',
        credentials: auth.credentials ?? 'same-origin',
        headers: buildHeaders(resourceId, false),
        ...(opts?.signal ? { signal: opts.signal } : {}),
      });
      if (resp.status === 404) return null;
      const json = await resp.json().catch(() => undefined);
      if (!resp.ok) {
        const err = responseError(resp.status, json);
        throw Object.assign(err, { status: resp.status });
      }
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
        throw new Error('Invalid credential version.');
      }
      const resp = await fetch(apiPath(`/v1/credentials/${name}/revoke`), {
        method: 'POST',
        credentials: auth.credentials ?? 'same-origin',
        headers: buildHeaders(resourceId, true),
        body: JSON.stringify({ version }),
      });
      const json = await resp.json().catch(() => undefined);
      if (!resp.ok) {
        const err = responseError(resp.status, json);
        throw Object.assign(err, { status: resp.status });
      }
    },
  };
}
