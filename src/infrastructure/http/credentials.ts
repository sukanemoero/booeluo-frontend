import { apiPath, record, responseError, type AuthTransportOptions } from './client.ts';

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

export interface CredentialsAPI {
  upload(input: CredentialUploadInput): Promise<CredentialUploadResult>;
  revoke(name: string, resourceId: number, version: number): Promise<void>;
}

/** Write-only OpenBao credential/TLS uploader through the authenticated BFF.
 * Secret bytes are never logged, persisted, or echoed back. */
export function createCredentialsAPI(auth: AuthTransportOptions = {}): CredentialsAPI {
  const buildHeaders = (resourceId: number): Record<string, string> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Core-Resource-Id': String(resourceId),
    };
    const csrf = auth.getCsrfToken?.();
    if (csrf) headers['X-CSRF-Token'] = csrf;
    return headers;
  };
  return {
    async upload(input) {
      const body: Record<string, string> = {};
      if (input.apiKey?.trim()) body.api_key = input.apiKey.trim();
      if (input.customCaPem?.trim()) body.custom_ca_pem = input.customCaPem.trim();
      if (input.clientCertPem?.trim()) body.client_cert_pem = input.clientCertPem.trim();
      if (input.clientKeyPem?.trim()) body.client_key_pem = input.clientKeyPem.trim();
      const resp = await fetch(apiPath(`/v1/credentials/${input.name}`), {
        method: 'POST',
        credentials: auth.credentials ?? 'same-origin',
        headers: buildHeaders(input.resourceId),
        body: JSON.stringify(body),
      });
      const json = await resp.json().catch(() => undefined);
      if (!resp.ok) throw responseError(resp.status, json);
      const r = record(json);
      return {
        credentialRef: String(r.credential_ref ?? `security:${input.name}`),
        credentialVersion: Number(r.credential_version ?? 1),
        hasApiKey: r.has_api_key === true,
        hasCustomCa: r.has_custom_ca === true,
        hasClientMtls: r.has_client_mtls === true,
      };
    },
    async revoke(name, resourceId, version) {
      const resp = await fetch(apiPath(`/v1/credentials/${name}/revoke`), {
        method: 'POST',
        credentials: auth.credentials ?? 'same-origin',
        headers: buildHeaders(resourceId),
        body: JSON.stringify({ version }),
      });
      const json = await resp.json().catch(() => undefined);
      if (!resp.ok) throw responseError(resp.status, json);
    },
  };
}
