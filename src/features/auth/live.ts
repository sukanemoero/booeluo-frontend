import type { JsonClient } from '../../infrastructure/http/client.ts';
import { array, bool, invalidResponse, record, string } from '../../infrastructure/http/client.ts';
import type { AudienceAvailability, AuthSession, AuthSessionAPI, AuthUserSummary } from './contract.ts';

function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function mapAudience(raw: unknown): AudienceAvailability {
  const r = record(raw);
  return Object.freeze({
    configured: bool(r.configured),
    available: bool(r.available),
    expiresAt: optionalString(r.expires_at),
    scopes: Object.freeze(array(r.scopes ?? []).map(string)),
    reason: optionalString(r.reason),
  });
}

function mapUser(raw: unknown): AuthUserSummary | null {
  if (raw === null || raw === undefined) return null;
  const u = record(raw);
  return Object.freeze({
    sub: string(u.sub),
    preferredUsername: optionalString(u.preferred_username),
    name: optionalString(u.name),
    acr: optionalString(u.acr),
  });
}

export function mapAuthSession(raw: unknown): AuthSession {
  const r = record(raw);
  const securityState = r.security_state;
  if (securityState !== 'ready' && securityState !== 'unavailable' && securityState !== 'unconfigured') {
    return invalidResponse();
  }
  const audiences = record(r.audiences);
  return Object.freeze({
    authConfigured: bool(r.auth_configured),
    authenticated: bool(r.authenticated),
    securityState,
    user: mapUser(r.user),
    csrfToken: optionalString(r.csrf_token),
    scopes: Object.freeze(array(r.scopes ?? []).map(string)),
    audiences: Object.freeze({
      core: mapAudience(audiences.core),
      backend: mapAudience(audiences.backend),
    }),
    expiresAt: optionalString(r.expires_at),
  });
}

export function createLiveAuthSessionAPI(http: JsonClient): AuthSessionAPI {
  return {
    async readSession(context) {
      return mapAuthSession(await http.get('/auth/session', undefined, context));
    },
    async refresh(context) {
      return mapAuthSession(await http.post('/auth/refresh', undefined, context));
    },
    async logout(context) {
      const r = record(await http.post('/auth/logout', undefined, context));
      return {
        loggedOut: r.logged_out === true,
        endSessionUrl: optionalString(r.end_session_url),
      };
    },
  };
}

/** Resolve only the current user's public-facing name. No administrative queries. */
export function createCoreAccountNameReader(http: JsonClient) {
  return async (signal: AbortSignal) => {
    const data = record(await http.get('/core/v1/me', undefined, { signal }));
    return string(data.name).trim().slice(0, 100);
  };
}
