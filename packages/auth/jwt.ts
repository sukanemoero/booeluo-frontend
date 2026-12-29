import { createPublicKey, verify, type JsonWebKey, type KeyObject } from 'node:crypto';
import type { TlsMaterial } from '../transport/endpoint.ts';
import { requestUpstreamJson } from '../transport/http.ts';

export class JwtVerificationError extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.code = code; }
}
const maxJwtBytes = 16384;
const maxJwksKeys = 64;
const defaultClockSkewSec = 30;
const defaultJwksTtlMs = 300_000;
const defaultJwksRefreshCooldownMs = 30_000;

export type VerifiedIdToken = Readonly<{
  sub: string;
  iss: string;
  aud: readonly string[];
  nonce: string;
  exp: number;
  iat: number;
  acr: string | null;
  authTime: number | null;
  sid: string | null;
  preferredUsername: string | null;
  name: string | null;
}>;
export type VerifiedAccessToken = Readonly<{
  sub: string | null;
  iss: string;
  aud: string;
  typ: string | null;
  jti: string | null;
  sid: string | null;
  clientId: string | null;
  acr: string | null;
  scopes: readonly string[];
  exp: number;
  iat: number | null;
}>;
export type VerifiedLogoutToken = Readonly<{
  sub: string | null;
  sid: string | null;
  jti: string;
  iss: string;
  iat: number;
}>;
export interface JwksResolver {
  getKey(kid: string): Promise<KeyObject>;
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> {
  if (!/^[A-Za-z0-9_-]{1,12288}$/.test(segment)) throw new JwtVerificationError('jwt_malformed');
  try {
    const parsed: unknown = JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new JwtVerificationError('jwt_malformed');
    return parsed as Record<string, unknown>;
  } catch (error) {
    if (error instanceof JwtVerificationError) throw error;
    throw new JwtVerificationError('jwt_malformed');
  }
}

export function parseJwksKeys(raw: unknown): ReadonlyMap<string, KeyObject> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new JwtVerificationError('jwks_invalid');
  const keys = (raw as Record<string, unknown>).keys;
  if (!Array.isArray(keys) || keys.length === 0 || keys.length > maxJwksKeys) throw new JwtVerificationError('jwks_invalid');
  const map = new Map<string, KeyObject>();
  for (const entry of keys) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const jwk = entry as Record<string, unknown>;
    if (jwk.kty !== 'RSA' || typeof jwk.kid !== 'string' || !jwk.kid || jwk.kid.length > 128) continue;
    if (jwk.use !== undefined && jwk.use !== 'sig') continue;
    if (jwk.alg !== undefined && jwk.alg !== 'RS256') continue;
    if (typeof jwk.n !== 'string' || typeof jwk.e !== 'string') continue;
    try {
      const publicKey = createPublicKey({ key: { kty: 'RSA', n: jwk.n, e: jwk.e } as JsonWebKey, format: 'jwk' });
      if (publicKey.asymmetricKeyType !== 'rsa') continue;
      map.set(jwk.kid, publicKey);
    } catch { /* Ignore malformed key entries; valid keys remain usable. */ }
  }
  if (map.size === 0) throw new JwtVerificationError('jwks_empty');
  return map;
}

/** Bounded-TTL RS256 JWKS cache. Rate-limits unknown-kid refresh and fails closed. */
export class RemoteJwksCache implements JwksResolver {
  private readonly jwksUrl: URL;
  private readonly tls: TlsMaterial | null;
  private readonly ttlMs: number;
  private readonly cooldownMs: number;
  private readonly now: () => number;
  private keys: ReadonlyMap<string, KeyObject> = new Map();
  private fetchedAt = 0;
  private lastRefreshAttemptAt = 0;
  private inflight: Promise<void> | null = null;

  constructor(jwksUrl: URL, tls: TlsMaterial | null = null, options: { ttlMs?: number; cooldownMs?: number; now?: () => number } = {}) {
    this.jwksUrl = jwksUrl;
    this.tls = tls;
    this.ttlMs = options.ttlMs ?? defaultJwksTtlMs;
    this.cooldownMs = options.cooldownMs ?? defaultJwksRefreshCooldownMs;
    this.now = options.now ?? (() => Date.now());
  }

  private async refresh(force: boolean): Promise<void> {
    const current = this.now();
    if (!force && this.keys.size > 0 && current - this.fetchedAt < this.ttlMs) return;
    if (force && this.lastRefreshAttemptAt > 0 && current - this.lastRefreshAttemptAt < this.cooldownMs) return;
    if (this.inflight) return this.inflight;
    this.lastRefreshAttemptAt = current;
    this.inflight = (async () => {
      try {
        const res = await requestUpstreamJson(this.jwksUrl, this.tls, {
          method: 'GET',
          path: this.jwksUrl.pathname + this.jwksUrl.search,
          timeoutMs: 5000,
          maxBytes: 131072,
        });
        if (res.status !== 200 || res.json === undefined) throw new JwtVerificationError('jwks_unavailable');
        this.keys = parseJwksKeys(res.json);
        this.fetchedAt = this.now();
      } catch (error) {
        if (error instanceof JwtVerificationError) throw error;
        throw new JwtVerificationError('jwks_unavailable');
      } finally {
        this.inflight = null;
      }
    })();
    return this.inflight;
  }

  async getKey(kid: string): Promise<KeyObject> {
    if (!kid || kid.length > 128) throw new JwtVerificationError('jwt_kid_invalid');
    const expired = this.keys.size === 0 || this.now() - this.fetchedAt >= this.ttlMs;
    if (expired) await this.refresh(false);
    let key = this.keys.get(kid);
    if (!key) {
      await this.refresh(true);
      key = this.keys.get(kid);
    }
    if (!key) throw new JwtVerificationError('jwt_unknown_kid');
    return key;
  }
}

export class StaticJwksResolver implements JwksResolver {
  private readonly keys: ReadonlyMap<string, KeyObject>;
  constructor(jwks: unknown) { this.keys = parseJwksKeys(jwks); }
  async getKey(kid: string): Promise<KeyObject> {
    const key = this.keys.get(kid);
    if (!key) throw new JwtVerificationError('jwt_unknown_kid');
    return key;
  }
}

async function verifyRs256Signature(token: string, jwks: JwksResolver): Promise<{ header: Record<string, unknown>; payload: Record<string, unknown> }> {
  if (typeof token !== 'string' || token.length === 0 || Buffer.byteLength(token, 'utf8') > maxJwtBytes) throw new JwtVerificationError('jwt_malformed');
  const parts = token.split('.');
  if (parts.length !== 3) throw new JwtVerificationError('jwt_malformed');
  const [headerPart, payloadPart, sigPart] = parts as [string, string, string];
  if (!/^[A-Za-z0-9_-]{32,2048}$/.test(sigPart)) throw new JwtVerificationError('jwt_malformed');
  const header = decodeBase64UrlJson(headerPart);
  if (header.alg !== 'RS256') throw new JwtVerificationError('jwt_alg_rejected');
  if ('jwk' in header || 'jku' in header || 'x5u' in header || 'x5c' in header || 'crit' in header) throw new JwtVerificationError('jwt_header_rejected');
  if (typeof header.kid !== 'string' || !header.kid) throw new JwtVerificationError('jwt_kid_missing');
  const key = await jwks.getKey(header.kid);
  const signature = Buffer.from(sigPart, 'base64url');
  const signingInput = Buffer.from(`${headerPart}.${payloadPart}`, 'ascii');
  if (!verify('RSA-SHA256', signingInput, key, signature)) throw new JwtVerificationError('jwt_signature_invalid');
  const payload = decodeBase64UrlJson(payloadPart);
  return { header, payload };
}

function optionalText(value: unknown, maxLen = 200): string | null {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxLen && !/[\u0000-\u001f\u007f]/.test(value) ? value : null;
}

export async function verifyIdToken(
  token: string,
  jwks: JwksResolver,
  expected: { issuer: string; clientId: string; nonce: string; nowSec?: number; clockSkewSec?: number },
): Promise<VerifiedIdToken> {
  const { header, payload } = await verifyRs256Signature(token, jwks);
  const typ = typeof header.typ === 'string' ? header.typ.toLowerCase() : null;
  if (typ !== null && typ !== 'jwt') throw new JwtVerificationError('id_token_type_invalid');
  const nowSec = expected.nowSec ?? Math.floor(Date.now() / 1000);
  const skew = expected.clockSkewSec ?? defaultClockSkewSec;
  if (payload.iss !== expected.issuer) throw new JwtVerificationError('jwt_issuer_mismatch');
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 255) throw new JwtVerificationError('jwt_subject_missing');
  const aud = typeof payload.aud === 'string' ? [payload.aud]
    : Array.isArray(payload.aud) && payload.aud.every((v): v is string => typeof v === 'string' && v.length > 0) ? payload.aud
    : null;
  if (!aud || !aud.includes(expected.clientId)) throw new JwtVerificationError('jwt_audience_mismatch');
  if (aud.length > 1 && payload.azp !== expected.clientId) throw new JwtVerificationError('jwt_azp_mismatch');
  if (payload.azp !== undefined && payload.azp !== expected.clientId) throw new JwtVerificationError('jwt_azp_mismatch');
  if (payload.nonce !== expected.nonce) throw new JwtVerificationError('id_token_nonce_mismatch');
  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp <= nowSec - skew) throw new JwtVerificationError('jwt_expired');
  if (typeof payload.iat !== 'number' || !Number.isFinite(payload.iat) || payload.iat > nowSec + skew) throw new JwtVerificationError('jwt_iat_invalid');
  if (payload.nbf !== undefined && (typeof payload.nbf !== 'number' || !Number.isFinite(payload.nbf) || payload.nbf > nowSec + skew)) throw new JwtVerificationError('jwt_not_yet_valid');
  return {
    sub: payload.sub,
    iss: expected.issuer,
    aud,
    nonce: expected.nonce,
    exp: Math.floor(payload.exp),
    iat: Math.floor(payload.iat),
    acr: optionalText(payload.acr, 64),
    authTime: typeof payload.auth_time === 'number' && Number.isFinite(payload.auth_time) ? Math.floor(payload.auth_time) : null,
    sid: optionalText(payload.sid, 128),
    preferredUsername: optionalText(payload.preferred_username, 128),
    name: optionalText(payload.name, 128),
  };
}

/** Verify an RS256 access token with exact single audience isolation.
 * Rejects ID tokens, multi-audience tokens, and audience mismatches. */
export async function verifyAccessToken(
  token: string,
  jwks: JwksResolver,
  expected: { issuer: string; audience: string; requiredType?: 'at+jwt' | null; clientId?: string; nowSec?: number; clockSkewSec?: number; maxLifetimeSec?: number },
): Promise<VerifiedAccessToken> {
  const { header, payload } = await verifyRs256Signature(token, jwks);
  const typ = typeof header.typ === 'string' ? header.typ.toLowerCase() : null;
  if (expected.requiredType && typ !== expected.requiredType && typ !== 'application/' + expected.requiredType) {
    throw new JwtVerificationError('access_token_type_invalid');
  }
  // Reject tokens carrying an OIDC ID-token nonce claim as API access tokens.
  if (payload.nonce !== undefined) throw new JwtVerificationError('access_token_nonce_forbidden');
  const nowSec = expected.nowSec ?? Math.floor(Date.now() / 1000);
  const skew = expected.clockSkewSec ?? defaultClockSkewSec;
  if (payload.iss !== expected.issuer) throw new JwtVerificationError('jwt_issuer_mismatch');
  // Exact single audience only: never accept multi-audience tokens.
  let exactAud: string | null = null;
  if (typeof payload.aud === 'string') exactAud = payload.aud;
  else if (Array.isArray(payload.aud) && payload.aud.length === 1 && typeof payload.aud[0] === 'string') exactAud = payload.aud[0];
  if (!exactAud || exactAud !== expected.audience) throw new JwtVerificationError('jwt_audience_mismatch');
  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp <= nowSec - skew) throw new JwtVerificationError('jwt_expired');
  if (payload.nbf !== undefined && (typeof payload.nbf !== 'number' || !Number.isFinite(payload.nbf) || payload.nbf > nowSec + skew)) throw new JwtVerificationError('jwt_not_yet_valid');
  const iat = typeof payload.iat === 'number' && Number.isFinite(payload.iat) ? Math.floor(payload.iat) : null;
  const exp = Math.floor(payload.exp);
  if (expected.maxLifetimeSec !== undefined) {
    if (iat !== null && exp - iat > expected.maxLifetimeSec) throw new JwtVerificationError('jwt_lifetime_exceeded');
    if (exp - nowSec > expected.maxLifetimeSec + skew) throw new JwtVerificationError('jwt_lifetime_exceeded');
  }
  const tokenClientId = optionalText(payload.client_id, 128) ?? optionalText(payload.azp, 128);
  if (expected.clientId && tokenClientId !== expected.clientId) throw new JwtVerificationError('jwt_client_mismatch');
  const scopes = typeof payload.scope === 'string' ? payload.scope.split(/\s+/).filter(Boolean) : [];
  return {
    sub: optionalText(payload.sub, 255),
    iss: expected.issuer,
    aud: exactAud,
    typ,
    jti: optionalText(payload.jti, 128),
    sid: optionalText(payload.sid, 128),
    clientId: tokenClientId,
    acr: optionalText(payload.acr, 64),
    scopes,
    exp,
    iat,
  };
}

/** Verify an OIDC Back-Channel Logout 1.0 RS256 logout_token.
 * Rejects ID/access tokens (forbids nonce), requires backchannel-logout event,
 * jti, and at least one of sid or sub. */
export async function verifyLogoutToken(
  token: string,
  jwks: JwksResolver,
  expected: { issuer: string; clientId: string; nowSec?: number; clockSkewSec?: number },
): Promise<VerifiedLogoutToken> {
  const { header, payload } = await verifyRs256Signature(token, jwks);
  const typ = typeof header.typ === 'string' ? header.typ.toLowerCase() : null;
  if (typ !== null && typ !== 'jwt' && typ !== 'logout+jwt' && typ !== 'application/logout+jwt') {
    throw new JwtVerificationError('logout_token_type_invalid');
  }
  if (payload.nonce !== undefined) throw new JwtVerificationError('logout_token_nonce_forbidden');
  const nowSec = expected.nowSec ?? Math.floor(Date.now() / 1000);
  const skew = expected.clockSkewSec ?? defaultClockSkewSec;
  if (payload.iss !== expected.issuer) throw new JwtVerificationError('jwt_issuer_mismatch');
  const aud = typeof payload.aud === 'string' ? [payload.aud]
    : Array.isArray(payload.aud) && payload.aud.every((v): v is string => typeof v === 'string' && v.length > 0) ? payload.aud
    : null;
  if (!aud || !aud.includes(expected.clientId)) throw new JwtVerificationError('jwt_audience_mismatch');
  const events = payload.events;
  if (!events || typeof events !== 'object' || Array.isArray(events) || !Object.hasOwn(events, 'http://schemas.openid.net/event/backchannel-logout')) {
    throw new JwtVerificationError('logout_token_events_invalid');
  }
  if (typeof payload.iat !== 'number' || !Number.isFinite(payload.iat) || payload.iat > nowSec + skew || nowSec - payload.iat > 300 + skew) {
    throw new JwtVerificationError('jwt_iat_invalid');
  }
  if (payload.exp !== undefined && (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp <= nowSec - skew)) {
    throw new JwtVerificationError('jwt_expired');
  }
  const jti = optionalText(payload.jti, 128);
  if (!jti) throw new JwtVerificationError('logout_token_jti_missing');
  const sub = optionalText(payload.sub, 255);
  const sid = optionalText(payload.sid, 128);
  if (!sub && !sid) throw new JwtVerificationError('logout_token_target_missing');
  return { sub, sid, jti, iss: expected.issuer, iat: Math.floor(payload.iat) };
}
