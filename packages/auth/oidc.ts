import { createHash } from 'node:crypto';
import { normalizeBrowserUrl, normalizeServiceUrl, type TlsMaterial } from '../transport/endpoint.ts';
import { requestUpstreamJson } from '../transport/http.ts';
import { RemoteJwksCache, verifyAccessToken, verifyIdToken, verifyLogoutToken, type JwksResolver } from './jwt.ts';
import { BffSessionStore, type AudienceToken, type SessionRecord } from './session.ts';

export class OidcError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, status = 400) { super(code); this.code = code; this.status = status; }
}
export type OidcEndpoints = Readonly<{
  issuer: string;
  authorizationEndpoint: URL;
  tokenEndpoint: URL;
  jwksUri: URL;
  endSessionEndpoint: URL | null;
  revocationEndpoint: URL | null;
}>;
export type OidcClientConfig = Readonly<{
  issuer: string;
  clientId: string;
  clientSecret?: string | null;
  redirectUri: string;
  postLogoutRedirectUri?: string | null;
  scopes: readonly string[];
  backendScopes?: readonly string[];
  coreAudience: string;
  backendAudience?: string | null;
  requireRfc9068AccessToken?: boolean;
  requireCallbackIss?: boolean;
  publicAuthorizationEndpoint?: string | null;
  explicitEndpoints?: Partial<{
    authorizationEndpoint: string;
    tokenEndpoint: string;
    jwksUri: string;
    endSessionEndpoint: string;
    revocationEndpoint: string;
  }>;
  tls?: TlsMaterial | null;
  jwksOverride?: JwksResolver;
  frontendPort?: number;
}>;

function codeChallengeS256(verifier: string): string {
  return createHash('sha256').update(verifier, 'ascii').digest('base64url');
}

function buildBasicAuth(clientId: string, clientSecret: string): string {
  return 'Basic ' + Buffer.from(`${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`, 'utf8').toString('base64');
}

/** OIDC Authorization Code + PKCE S256 BFF client matching Security's pinned
 * Keycloak 26.8.4 realm contract (RFC 9207 iss, RFC 9068 at+jwt, RS256 JWKS,
 * refresh token rotation with single-flight locking, and strict audience isolation). */
export class OidcBffClient {
  readonly config: OidcClientConfig;
  readonly store: BffSessionStore;
  private readonly issuerUrl: URL;
  private readonly tls: TlsMaterial | null;
  private readonly now: () => number;
  private cachedEndpoints: { endpoints: OidcEndpoints; expiresAtMs: number } | null = null;
  private jwksCache: JwksResolver | null = null;
  private readonly refreshInflight = new Map<string, Promise<SessionRecord | null>>();
  private readonly seenLogoutJtis = new Map<string, number>();

  constructor(config: OidcClientConfig, store: BffSessionStore, now: () => number = () => Date.now()) {
    this.config = config;
    this.store = store;
    this.issuerUrl = normalizeServiceUrl(config.issuer, { allowPathPrefix: true, allowHttpLoopback: true, frontendPort: config.frontendPort ?? 0 });
    this.tls = config.tls ?? null;
    this.now = now;
    if (config.jwksOverride) this.jwksCache = config.jwksOverride;
  }

  private normalizeEndpoint(raw: string): URL {
    return normalizeServiceUrl(raw, { allowPathPrefix: true, allowHttpLoopback: true, frontendPort: this.config.frontendPort ?? 0 });
  }

  private browserEndpoint(raw: string): URL {
    return normalizeBrowserUrl(raw, { allowPathPrefix: true, allowHttpLoopback: true, frontendPort: this.config.frontendPort ?? 0 });
  }

  async resolveEndpoints(force = false): Promise<OidcEndpoints> {
    const current = this.now();
    if (!force && this.cachedEndpoints && current < this.cachedEndpoints.expiresAtMs) {
      return this.cachedEndpoints.endpoints;
    }
    const explicit = this.config.explicitEndpoints;
    if (explicit?.authorizationEndpoint && explicit.tokenEndpoint && explicit.jwksUri) {
      const endpoints: OidcEndpoints = {
        issuer: this.config.issuer,
        authorizationEndpoint: this.browserEndpoint(this.config.publicAuthorizationEndpoint ?? explicit.authorizationEndpoint),
        tokenEndpoint: this.normalizeEndpoint(explicit.tokenEndpoint),
        jwksUri: this.normalizeEndpoint(explicit.jwksUri),
        endSessionEndpoint: explicit.endSessionEndpoint ? this.browserEndpoint(explicit.endSessionEndpoint) : null,
        revocationEndpoint: explicit.revocationEndpoint ? this.normalizeEndpoint(explicit.revocationEndpoint) : null,
      };
      this.cachedEndpoints = { endpoints, expiresAtMs: current + 300_000 };
      if (!this.config.jwksOverride && !this.jwksCache) this.jwksCache = new RemoteJwksCache(endpoints.jwksUri, this.tls, { now: this.now });
      return endpoints;
    }
    const discoveryPath = `${this.issuerUrl.pathname.replace(/\/$/, '')}/.well-known/openid-configuration`;
    let res;
    try {
      res = await requestUpstreamJson(this.issuerUrl, this.tls, { method: 'GET', path: discoveryPath, timeoutMs: 4000, maxBytes: 131072 });
    } catch {
      this.cachedEndpoints = null;
      throw new OidcError('security_unavailable', 503);
    }
    if (res.status !== 200 || !res.json || typeof res.json !== 'object' || Array.isArray(res.json)) {
      this.cachedEndpoints = null;
      throw new OidcError('security_unavailable', 503);
    }
    const doc = res.json as Record<string, unknown>;
    if (doc.issuer !== this.config.issuer) throw new OidcError('oidc_issuer_mismatch', 502);
    if (typeof doc.authorization_endpoint !== 'string' || typeof doc.token_endpoint !== 'string' || typeof doc.jwks_uri !== 'string') {
      throw new OidcError('oidc_discovery_invalid', 502);
    }
    const endpoints: OidcEndpoints = {
      issuer: this.config.issuer,
      authorizationEndpoint: this.browserEndpoint(this.config.publicAuthorizationEndpoint ?? doc.authorization_endpoint),
      tokenEndpoint: this.normalizeEndpoint(explicit?.tokenEndpoint ?? doc.token_endpoint),
      jwksUri: this.normalizeEndpoint(explicit?.jwksUri ?? doc.jwks_uri),
      endSessionEndpoint: typeof (explicit?.endSessionEndpoint ?? doc.end_session_endpoint) === 'string'
        ? this.browserEndpoint((explicit?.endSessionEndpoint ?? doc.end_session_endpoint) as string) : null,
      revocationEndpoint: typeof (explicit?.revocationEndpoint ?? doc.revocation_endpoint) === 'string'
        ? this.normalizeEndpoint((explicit?.revocationEndpoint ?? doc.revocation_endpoint) as string) : null,
    };
    this.cachedEndpoints = { endpoints, expiresAtMs: current + 300_000 };
    if (!this.config.jwksOverride && !this.jwksCache) this.jwksCache = new RemoteJwksCache(endpoints.jwksUri, this.tls, { now: this.now });
    return endpoints;
  }

  async probeSecurity(): Promise<'ready' | 'unavailable'> {
    try {
      const endpoints = await this.resolveEndpoints(true);
      if (this.config.explicitEndpoints?.jwksUri && !this.config.jwksOverride) {
        const res = await requestUpstreamJson(endpoints.jwksUri, this.tls, { method: 'GET', path: endpoints.jwksUri.pathname + endpoints.jwksUri.search, timeoutMs: 3000, maxBytes: 131072 });
        if (res.status !== 200) return 'unavailable';
      }
      return 'ready';
    } catch {
      return 'unavailable';
    }
  }

  async beginLogin(returnTo: string, options?: { acrValues?: 'aal1' | 'aal2' }): Promise<{ authorizationUrl: string; txCookieHeader: string }> {
    // Always verify live Security availability before starting a new login so
    // an outage fails closed with 503 instead of redirecting into a dead peer.
    const endpoints = await this.resolveEndpoints(true);
    // Explicit endpoints skip discovery, so nothing has contacted Security yet.
    if (this.config.explicitEndpoints?.jwksUri && await this.probeSecurity() !== 'ready') throw new OidcError('security_unavailable', 503);
    const { tx, txCookieHeader } = this.store.createTransaction(returnTo, { target: 'core' });
    const authorize = new URL(endpoints.authorizationEndpoint.href);
    authorize.searchParams.set('response_type', 'code');
    authorize.searchParams.set('client_id', this.config.clientId);
    authorize.searchParams.set('redirect_uri', this.config.redirectUri);
    authorize.searchParams.set('scope', this.config.scopes.join(' '));
    authorize.searchParams.set('state', tx.state);
    authorize.searchParams.set('nonce', tx.nonce);
    authorize.searchParams.set('code_challenge', codeChallengeS256(tx.codeVerifier));
    authorize.searchParams.set('code_challenge_method', 'S256');
    if (options?.acrValues) authorize.searchParams.set('acr_values', options.acrValues);
    return { authorizationUrl: authorize.href, txCookieHeader };
  }

  /** Step 2 of the two-step PKCE S256 login flow: silent prompt=none request
   * for a distinct single-audience Backend API token bound to the existing session. */
  async beginBackendLogin(session: SessionRecord, returnTo: string): Promise<{ authorizationUrl: string; txCookieHeader: string }> {
    if (!this.config.backendAudience) throw new OidcError('backend_audience_unconfigured', 503);
    const endpoints = await this.resolveEndpoints();
    const { tx, txCookieHeader } = this.store.createTransaction(returnTo, { target: 'backend', sessionId: session.id });
    const requestedScopes = (this.config.backendScopes && this.config.backendScopes.length > 0)
      ? this.config.backendScopes
      : ['openid', 'backend-api-audience', 'backend.jobs.read', 'backend.jobs.write', 'backend.jobs.admin'];
    const authorize = new URL(endpoints.authorizationEndpoint.href);
    authorize.searchParams.set('response_type', 'code');
    authorize.searchParams.set('client_id', this.config.clientId);
    authorize.searchParams.set('redirect_uri', this.config.redirectUri);
    authorize.searchParams.set('scope', requestedScopes.join(' '));
    authorize.searchParams.set('prompt', 'none');
    authorize.searchParams.set('state', tx.state);
    authorize.searchParams.set('nonce', tx.nonce);
    authorize.searchParams.set('code_challenge', codeChallengeS256(tx.codeVerifier));
    authorize.searchParams.set('code_challenge_method', 'S256');
    if (session.user.acr) authorize.searchParams.set('acr_values', session.user.acr);
    return { authorizationUrl: authorize.href, txCookieHeader };
  }

  private async postTokenForm(endpoint: URL, form: URLSearchParams): Promise<Record<string, unknown>> {
    const headers: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded' };
    if (this.config.clientSecret) {
      headers.Authorization = buildBasicAuth(this.config.clientId, this.config.clientSecret);
    } else {
      form.set('client_id', this.config.clientId);
    }
    let res;
    try {
      res = await requestUpstreamJson(endpoint, this.tls, {
        method: 'POST',
        path: endpoint.pathname + endpoint.search,
        headers,
        body: form.toString(),
        timeoutMs: 6000,
        maxBytes: 65536,
      });
    } catch {
      throw new OidcError('security_unavailable', 503);
    }
    if (res.status !== 200 || !res.json || typeof res.json !== 'object' || Array.isArray(res.json)) {
      const errCode = res.json && typeof res.json === 'object' && typeof (res.json as Record<string, unknown>).error === 'string'
        ? (res.json as Record<string, unknown>).error as string : 'token_exchange_failed';
      throw new OidcError(errCode === 'invalid_grant' ? 'invalid_grant' : 'token_exchange_failed', res.status >= 500 ? 503 : 401);
    }
    return res.json as Record<string, unknown>;
  }

  async completeCallback(
    params: URLSearchParams,
    cookieHeader: string | undefined,
  ): Promise<{ session: SessionRecord; sessionCookieHeader: string | null; clearTxCookieHeader: string; returnTo: string; nextRedirect: string | null }> {
    const clearTxCookieHeader = this.store.clearTxCookieHeader();
    const oauthError = params.get('error');
    if (oauthError) {
      const tx = this.store.consumeTransaction(params.get('state'), cookieHeader);
      if (tx?.target === 'backend') {
        const session = this.store.getSession(cookieHeader, true);
        if (session && session.id === tx.sessionId && (
          oauthError === 'login_required'
          || oauthError === 'consent_required'
          || oauthError === 'interaction_required'
          || oauthError === 'account_selection_required'
        )) {
          // Keep the valid Core session intact and report honest partial availability.
          session.backendToken = null;
          session.backendUnavailableReason = oauthError;
          return { session, sessionCookieHeader: null, clearTxCookieHeader, returnTo: tx.returnTo, nextRedirect: null };
        }
      }
      throw new OidcError('oidc_authorization_denied', 401);
    }
    const code = params.get('code');
    const state = params.get('state');
    const iss = params.get('iss');
    // RFC 9207 issuer check: required by default because Keycloak 26 emits iss.
    if (iss !== null) {
      if (iss !== this.config.issuer) throw new OidcError('oidc_issuer_mismatch', 400);
    } else if (this.config.requireCallbackIss !== false) {
      throw new OidcError('oidc_issuer_missing', 400);
    }
    const tx = this.store.consumeTransaction(state, cookieHeader);
    if (!tx) throw new OidcError('oidc_state_invalid', 400);
    if (!code || code.length > 2048 || /[\u0000-\u001f\u007f]/.test(code)) throw new OidcError('oidc_code_missing', 400);

    const endpoints = await this.resolveEndpoints();
    const form = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.config.redirectUri,
      code_verifier: tx.codeVerifier,
    });
    const tokenBody = await this.postTokenForm(endpoints.tokenEndpoint, form);
    const idTokenRaw = typeof tokenBody.id_token === 'string' ? tokenBody.id_token : null;
    const accessTokenRaw = typeof tokenBody.access_token === 'string' ? tokenBody.access_token : null;
    const refreshTokenRaw = typeof tokenBody.refresh_token === 'string' && tokenBody.refresh_token.length <= 8192 ? tokenBody.refresh_token : null;
    if (!idTokenRaw || !accessTokenRaw) throw new OidcError('oidc_tokens_missing', 502);
    const jwks = this.jwksCache ?? new RemoteJwksCache(endpoints.jwksUri, this.tls, { now: this.now });
    const nowSec = Math.floor(this.now() / 1000);
    const verifiedId = await verifyIdToken(idTokenRaw, jwks, {
      issuer: this.config.issuer,
      clientId: this.config.clientId,
      nonce: tx.nonce,
      nowSec,
    }).catch((err: unknown) => {
      throw new OidcError(err instanceof Error && 'code' in err ? String((err as { code: unknown }).code) : 'id_token_invalid', 401);
    });

    if (tx.target === 'backend') {
      if (!this.config.backendAudience) throw new OidcError('backend_audience_unconfigured', 503);
      const session = this.store.getSession(cookieHeader, true);
      if (!session || session.id !== tx.sessionId) {
        throw new OidcError('unauthenticated', 401);
      }
      const verifiedBackend = await verifyAccessToken(accessTokenRaw, jwks, {
        issuer: this.config.issuer,
        audience: this.config.backendAudience,
        requiredType: this.config.requireRfc9068AccessToken !== false ? 'at+jwt' : null,
        clientId: this.config.clientId,
        nowSec,
        maxLifetimeSec: 300,
      }).catch((err: unknown) => {
        throw new OidcError(err instanceof Error && 'code' in err ? String((err as { code: unknown }).code) : 'access_token_invalid', 401);
      });
      if (verifiedId.sub !== session.user.sub || verifiedBackend.sub !== session.user.sub) {
        throw new OidcError('token_subject_mismatch', 401);
      }
      if ((session.user.sid ?? null) !== (verifiedId.sid ?? null)) {
        throw new OidcError('token_session_mismatch', 401);
      }
      if (verifiedBackend.sid !== null && session.user.sid && verifiedBackend.sid !== session.user.sid) {
        throw new OidcError('token_session_mismatch', 401);
      }
      session.backendToken = {
        token: accessTokenRaw,
        audience: verifiedBackend.aud,
        scopes: verifiedBackend.scopes,
        expiresAtMs: verifiedBackend.exp * 1000,
        acr: verifiedBackend.acr ?? verifiedId.acr ?? session.user.acr,
      };
      session.backendRefreshToken = refreshTokenRaw;
      session.backendUnavailableReason = null;
      return { session, sessionCookieHeader: null, clearTxCookieHeader, returnTo: tx.returnTo, nextRedirect: null };
    }

    const verifiedAccess = await verifyAccessToken(accessTokenRaw, jwks, {
      issuer: this.config.issuer,
      audience: this.config.coreAudience,
      requiredType: this.config.requireRfc9068AccessToken !== false ? 'at+jwt' : null,
      clientId: this.config.clientId,
      nowSec,
      maxLifetimeSec: 300,
    }).catch((err: unknown) => {
      throw new OidcError(err instanceof Error && 'code' in err ? String((err as { code: unknown }).code) : 'access_token_invalid', 401);
    });
    if (verifiedAccess.sub !== verifiedId.sub) {
      throw new OidcError('token_subject_mismatch', 401);
    }
    const coreToken: AudienceToken = {
      token: accessTokenRaw,
      audience: verifiedAccess.aud,
      scopes: verifiedAccess.scopes,
      expiresAtMs: verifiedAccess.exp * 1000,
      acr: verifiedAccess.acr ?? verifiedId.acr,
    };
    const { session, sessionCookieHeader } = this.store.createAuthenticatedSession({
      ...(cookieHeader !== undefined ? { previousCookieHeader: cookieHeader } : {}),
      user: {
        sub: verifiedId.sub,
        preferredUsername: verifiedId.preferredUsername,
        name: verifiedId.name,
        acr: verifiedId.acr,
        authTime: verifiedId.authTime,
        sid: verifiedId.sid,
      },
      coreToken,
      backendToken: null,
      coreRefreshToken: refreshTokenRaw,
      backendRefreshToken: null,
      idTokenHint: idTokenRaw,
    });
    const nextRedirect = this.config.backendAudience
      ? `/auth/login/backend?return_to=${encodeURIComponent(tx.returnTo)}`
      : null;
    return { session, sessionCookieHeader, clearTxCookieHeader, returnTo: tx.returnTo, nextRedirect };
  }

  /** Single-flight refresh rotation for the distinct Backend API audience token. */
  async refreshBackendToken(session: SessionRecord): Promise<SessionRecord | null> {
    if (!this.config.backendAudience || !session.backendRefreshToken) return null;
    const lockKey = `${session.id}:backend`;
    const existing = this.refreshInflight.get(lockKey);
    if (existing) return existing;
    const promise = (async (): Promise<SessionRecord | null> => {
      try {
        const endpoints = await this.resolveEndpoints();
        const form = new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: session.backendRefreshToken!,
        });
        const tokenBody = await this.postTokenForm(endpoints.tokenEndpoint, form);
        const accessTokenRaw = typeof tokenBody.access_token === 'string' ? tokenBody.access_token : null;
        if (!accessTokenRaw) return null;
        const jwks = this.jwksCache ?? new RemoteJwksCache(endpoints.jwksUri, this.tls, { now: this.now });
        const verifiedBackend = await verifyAccessToken(accessTokenRaw, jwks, {
          issuer: this.config.issuer,
          audience: this.config.backendAudience!,
          requiredType: this.config.requireRfc9068AccessToken !== false ? 'at+jwt' : null,
          clientId: this.config.clientId,
          nowSec: Math.floor(this.now() / 1000),
          maxLifetimeSec: 300,
        });
        if (verifiedBackend.sub !== session.user.sub || (verifiedBackend.sid !== null && session.user.sid && verifiedBackend.sid !== session.user.sid)) {
          session.backendToken = null;
          session.backendRefreshToken = null;
          return null;
        }
        session.backendToken = {
          token: accessTokenRaw,
          audience: verifiedBackend.aud,
          scopes: verifiedBackend.scopes,
          expiresAtMs: verifiedBackend.exp * 1000,
          acr: verifiedBackend.acr ?? session.user.acr,
        };
        session.backendUnavailableReason = null;
        if (typeof tokenBody.refresh_token === 'string' && tokenBody.refresh_token.length <= 8192) {
          session.backendRefreshToken = tokenBody.refresh_token;
        }
        return session;
      } catch (error) {
        if (error instanceof OidcError && error.code === 'invalid_grant') {
          session.backendToken = null;
          session.backendRefreshToken = null;
          session.backendUnavailableReason = 'backend_refresh_expired';
          return null;
        }
        throw error;
      } finally {
        this.refreshInflight.delete(lockKey);
      }
    })();
    this.refreshInflight.set(lockKey, promise);
    return promise;
  }

  /** Single-flight refresh rotation per session (safe under refreshTokenMaxReuse=0). */
  async refreshCoreToken(session: SessionRecord): Promise<SessionRecord | null> {
    if (!session.coreRefreshToken) return null;
    const existing = this.refreshInflight.get(session.id);
    if (existing) return existing;
    const promise = (async (): Promise<SessionRecord | null> => {
      try {
        const endpoints = await this.resolveEndpoints();
        const form = new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: session.coreRefreshToken!,
        });
        const tokenBody = await this.postTokenForm(endpoints.tokenEndpoint, form);
        const accessTokenRaw = typeof tokenBody.access_token === 'string' ? tokenBody.access_token : null;
        if (!accessTokenRaw) throw new OidcError('oidc_tokens_missing', 502);
        const jwks = this.jwksCache ?? new RemoteJwksCache(endpoints.jwksUri, this.tls, { now: this.now });
        const verifiedAccess = await verifyAccessToken(accessTokenRaw, jwks, {
          issuer: this.config.issuer,
          audience: this.config.coreAudience,
          requiredType: this.config.requireRfc9068AccessToken !== false ? 'at+jwt' : null,
          clientId: this.config.clientId,
          nowSec: Math.floor(this.now() / 1000),
          maxLifetimeSec: 300,
        });
        if (verifiedAccess.sub !== session.user.sub || (verifiedAccess.sid !== null && session.user.sid && verifiedAccess.sid !== session.user.sid)) {
          this.store.deleteSession(session.id);
          return null;
        }
        session.coreToken = {
          token: accessTokenRaw,
          audience: verifiedAccess.aud,
          scopes: verifiedAccess.scopes,
          expiresAtMs: verifiedAccess.exp * 1000,
          acr: verifiedAccess.acr ?? session.user.acr,
        };
        if (typeof tokenBody.refresh_token === 'string' && tokenBody.refresh_token.length <= 8192) {
          session.coreRefreshToken = tokenBody.refresh_token;
        }
        return session;
      } catch (error) {
        if (error instanceof OidcError && error.code === 'invalid_grant') {
          this.store.deleteSession(session.id);
          return null;
        }
        throw error;
      } finally {
        this.refreshInflight.delete(session.id);
      }
    })();
    this.refreshInflight.set(session.id, promise);
    return promise;
  }

  async logout(session: SessionRecord | null): Promise<{ clearCookieHeader: string; endSessionUrl: string | null }> {
    const refreshTokens = Array.from(new Set([
      session?.coreRefreshToken ?? null,
      session?.backendRefreshToken ?? null,
    ].filter((t): t is string => typeof t === 'string' && t.length > 0)));
    if (session) this.store.deleteSession(session.id);
    const clearCookieHeader = this.store.clearSessionCookieHeader();
    let endSessionUrl: string | null = null;
    try {
      const endpoints = await this.resolveEndpoints();
      if (refreshTokens.length > 0 && endpoints.revocationEndpoint) {
        await Promise.all(refreshTokens.map(async (refreshToken) => {
          const form = new URLSearchParams({ token: refreshToken, token_type_hint: 'refresh_token' });
          const headers: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded' };
          if (this.config.clientSecret) headers.Authorization = buildBasicAuth(this.config.clientId, this.config.clientSecret);
          else form.set('client_id', this.config.clientId);
          await requestUpstreamJson(endpoints.revocationEndpoint!, this.tls, {
            method: 'POST',
            path: endpoints.revocationEndpoint!.pathname + endpoints.revocationEndpoint!.search,
            headers,
            body: form.toString(),
            timeoutMs: 3000,
            maxBytes: 16384,
          }).catch(() => { /* Best-effort revocation; local session is already terminated. */ });
        }));
      }
      if (endpoints.endSessionEndpoint) {
        const end = new URL(endpoints.endSessionEndpoint.href);
        end.searchParams.set('client_id', this.config.clientId);
        if (session?.idTokenHint) end.searchParams.set('id_token_hint', session.idTokenHint);
        if (this.config.postLogoutRedirectUri) end.searchParams.set('post_logout_redirect_uri', this.config.postLogoutRedirectUri);
        endSessionUrl = end.href;
      }
    } catch { /* Security outage must never block local logout. */ }
    return { clearCookieHeader, endSessionUrl };
  }

  /** OIDC Back-Channel Logout 1.0 receiver: verifies signed logout_token and
   * revokes matching BFF sessions by sid/sub. */
  async handleBackchannelLogout(logoutToken: string): Promise<number> {
    const endpoints = await this.resolveEndpoints();
    const jwks = this.jwksCache ?? new RemoteJwksCache(endpoints.jwksUri, this.tls, { now: this.now });
    const nowMs = this.now();
    const nowSec = Math.floor(nowMs / 1000);
    const verified = await verifyLogoutToken(logoutToken, jwks, {
      issuer: this.config.issuer,
      clientId: this.config.clientId,
      nowSec,
    }).catch((err: unknown) => {
      throw new OidcError(err instanceof Error && 'code' in err ? String((err as { code: unknown }).code) : 'logout_token_invalid', 400);
    });
    // Prune expired JTIs (keep 10 min window).
    for (const [k, exp] of this.seenLogoutJtis) {
      if (exp <= nowMs) this.seenLogoutJtis.delete(k);
    }
    if (this.seenLogoutJtis.has(verified.jti)) {
      throw new OidcError('logout_token_replayed', 400);
    }
    if (this.seenLogoutJtis.size >= 4096) {
      const oldest = this.seenLogoutJtis.keys().next().value;
      if (oldest) this.seenLogoutJtis.delete(oldest);
    }
    this.seenLogoutJtis.set(verified.jti, nowMs + 600_000);
    return this.store.deleteSessionsBySidOrSub(verified.sid, verified.sub);
  }
}
