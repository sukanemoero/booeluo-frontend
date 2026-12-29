import { randomBytes, timingSafeEqual } from 'node:crypto';

export type AudienceSlot = 'core' | 'backend';
export type AudienceToken = Readonly<{
  token: string;
  audience: string;
  scopes: readonly string[];
  expiresAtMs: number;
  acr: string | null;
}>;
export type SessionUser = Readonly<{
  sub: string;
  preferredUsername: string | null;
  name: string | null;
  acr: string | null;
  authTime: number | null;
  sid?: string | null;
}>;
export type SessionRecord = {
  readonly id: string;
  readonly csrfToken: string;
  readonly user: SessionUser;
  readonly createdAtMs: number;
  readonly absoluteExpiresAtMs: number;
  lastSeenAtMs: number;
  // Tokens are strictly segregated by service audience. A Core token can
  // never occupy the Backend slot or be forwarded to Backend.
  coreToken: AudienceToken | null;
  backendToken: AudienceToken | null;
  coreRefreshToken: string | null;
  backendRefreshToken: string | null;
  backendUnavailableReason: string | null;
  idTokenHint: string | null;
};
export type PendingAuthTransaction = Readonly<{
  state: string;
  bindingId: string;
  nonce: string;
  codeVerifier: string;
  returnTo: string;
  target: AudienceSlot;
  sessionId: string | null;
  createdAtMs: number;
  expiresAtMs: number;
}>;
export type PublicAudienceStatus = Readonly<{
  configured: boolean;
  available: boolean;
  expires_at: string | null;
  scopes: readonly string[];
  reason?: string;
}>;
export type PublicSessionSummary = Readonly<{
  auth_configured: boolean;
  authenticated: boolean;
  security_state: 'ready' | 'unavailable' | 'unconfigured';
  user: Readonly<{ sub: string; preferred_username: string | null; name: string | null; acr: string | null }> | null;
  csrf_token: string | null;
  scopes: readonly string[];
  audiences: Readonly<{ core: PublicAudienceStatus; backend: PublicAudienceStatus }>;
  expires_at: string | null;
}>;

export type SessionStoreOptions = Readonly<{
  secureCookie: boolean;
  coreAudience: string;
  backendAudience: string | null;
  idleTimeoutMs?: number;
  absoluteTimeoutMs?: number;
  transactionTtlMs?: number;
  maxSessions?: number;
  maxTransactions?: number;
  now?: () => number;
}>;

export function parseCookieHeader(header: string | undefined): ReadonlyMap<string, string> {
  const result = new Map<string, string>();
  if (!header || header.length > 8192) return result;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (name && value && !result.has(name)) result.set(name, value);
  }
  return result;
}

export function safeReturnTo(value: string | null | undefined, fallback = '/posts'): string {
  if (!value || value.length > 512) return fallback;
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return fallback;
  if (/[\u0000-\u001f\u007f]/.test(value)) return fallback;
  if (/^\/(?:auth|v1|core|health|runtime-config\.json|healthz)(?:\/|\?|$)/.test(value)) return fallback;
  return value;
}

function equalSecret(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  return ba.byteLength === bb.byteLength && timingSafeEqual(ba, bb);
}

/** Server-side OIDC session, CSRF, PKCE transaction, and audience-isolated token store. */
export class BffSessionStore {
  readonly sessionCookieName: string;
  readonly txCookieName: string;
  readonly secureCookie: boolean;
  readonly coreAudience: string;
  readonly backendAudience: string | null;
  private readonly idleTimeoutMs: number;
  private readonly absoluteTimeoutMs: number;
  private readonly transactionTtlMs: number;
  private readonly maxSessions: number;
  private readonly maxTransactions: number;
  private readonly now: () => number;
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly transactions = new Map<string, PendingAuthTransaction>();

  constructor(options: SessionStoreOptions) {
    if (!options.coreAudience) throw new Error('coreAudience is required.');
    if (options.backendAudience !== null && options.backendAudience === options.coreAudience) {
      throw new Error('Core and Backend token audiences must be distinct.');
    }
    this.secureCookie = options.secureCookie;
    this.sessionCookieName = options.secureCookie ? '__Host-booeluo_sid' : 'booeluo_sid';
    this.txCookieName = options.secureCookie ? '__Host-booeluo_tx' : 'booeluo_tx';
    this.coreAudience = options.coreAudience;
    this.backendAudience = options.backendAudience;
    // Defaults match pinned Security realm (15m idle / 2h max lifespan).
    this.idleTimeoutMs = options.idleTimeoutMs ?? 900_000;
    this.absoluteTimeoutMs = options.absoluteTimeoutMs ?? 7_200_000;
    this.transactionTtlMs = options.transactionTtlMs ?? 300_000;
    this.maxSessions = options.maxSessions ?? 2048;
    this.maxTransactions = options.maxTransactions ?? 1024;
    this.now = options.now ?? (() => Date.now());
  }

  private prune(): void {
    const current = this.now();
    for (const [id, s] of this.sessions) {
      if (current >= s.absoluteExpiresAtMs || current - s.lastSeenAtMs >= this.idleTimeoutMs) this.sessions.delete(id);
    }
    for (const [state, tx] of this.transactions) {
      if (current >= tx.expiresAtMs) this.transactions.delete(state);
    }
  }

  createTransaction(
    returnTo: string,
    options: { target?: AudienceSlot; sessionId?: string | null } = {},
  ): { tx: PendingAuthTransaction; txCookieHeader: string } {
    this.prune();
    if (this.transactions.size >= this.maxTransactions) {
      const oldest = this.transactions.keys().next().value;
      if (oldest) this.transactions.delete(oldest);
    }
    const createdAtMs = this.now();
    const tx: PendingAuthTransaction = {
      state: randomBytes(32).toString('base64url'),
      bindingId: randomBytes(32).toString('base64url'),
      nonce: randomBytes(32).toString('base64url'),
      codeVerifier: randomBytes(48).toString('base64url'),
      returnTo: safeReturnTo(returnTo),
      target: options.target ?? 'core',
      sessionId: options.sessionId ?? null,
      createdAtMs,
      expiresAtMs: createdAtMs + this.transactionTtlMs,
    };
    this.transactions.set(tx.state, tx);
    return { tx, txCookieHeader: this.formatCookie(this.txCookieName, tx.bindingId, Math.floor(this.transactionTtlMs / 1000)) };
  }

  /** Single-use consumption bound to the browser's login transaction cookie. */
  consumeTransaction(state: string | null, cookieHeader: string | undefined): PendingAuthTransaction | null {
    this.prune();
    if (!state || state.length > 128) return null;
    const tx = this.transactions.get(state);
    if (!tx) return null;
    // Always delete immediately so a state cannot be replayed or probed.
    this.transactions.delete(state);
    if (this.now() >= tx.expiresAtMs) return null;
    const cookies = parseCookieHeader(cookieHeader);
    const binding = cookies.get(this.txCookieName);
    if (!binding || !equalSecret(binding, tx.bindingId)) return null;
    return tx;
  }

  /** Always mint a brand-new session ID and discard any pre-existing session ID (anti-fixation). */
  createAuthenticatedSession(input: {
    previousCookieHeader?: string;
    user: SessionUser;
    coreToken: AudienceToken | null;
    backendToken?: AudienceToken | null;
    coreRefreshToken?: string | null;
    backendRefreshToken?: string | null;
    refreshToken?: string | null;
    idTokenHint?: string | null;
  }): { session: SessionRecord; sessionCookieHeader: string } {
    this.prune();
    const previousId = parseCookieHeader(input.previousCookieHeader).get(this.sessionCookieName);
    if (previousId) this.sessions.delete(previousId);
    if (input.coreToken && input.coreToken.audience !== this.coreAudience) {
      throw new Error('Core session token audience mismatch.');
    }
    if (input.backendToken) {
      if (!this.backendAudience || input.backendToken.audience !== this.backendAudience || input.backendToken.audience === this.coreAudience) {
        throw new Error('Backend session token audience mismatch.');
      }
    }
    if (this.sessions.size >= this.maxSessions) {
      const oldest = this.sessions.keys().next().value;
      if (oldest) this.sessions.delete(oldest);
    }
    const createdAtMs = this.now();
    const session: SessionRecord = {
      id: randomBytes(32).toString('base64url'),
      csrfToken: randomBytes(32).toString('base64url'),
      user: { ...input.user, sid: input.user.sid ?? null },
      createdAtMs,
      absoluteExpiresAtMs: createdAtMs + this.absoluteTimeoutMs,
      lastSeenAtMs: createdAtMs,
      coreToken: input.coreToken,
      backendToken: input.backendToken ?? null,
      coreRefreshToken: input.coreRefreshToken ?? input.refreshToken ?? null,
      backendRefreshToken: input.backendRefreshToken ?? null,
      backendUnavailableReason: null,
      idTokenHint: input.idTokenHint ?? null,
    };
    this.sessions.set(session.id, session);
    return { session, sessionCookieHeader: this.formatCookie(this.sessionCookieName, session.id, Math.floor(this.absoluteTimeoutMs / 1000)) };
  }

  getSession(cookieHeader: string | undefined, touch = true): SessionRecord | null {
    const id = parseCookieHeader(cookieHeader).get(this.sessionCookieName);
    if (!id) return null;
    const session = this.sessions.get(id);
    if (!session) return null;
    const current = this.now();
    if (current >= session.absoluteExpiresAtMs || current - session.lastSeenAtMs >= this.idleTimeoutMs) {
      this.sessions.delete(id);
      return null;
    }
    if (touch) session.lastSeenAtMs = current;
    return session;
  }

  deleteSession(sessionId: string): boolean {
    return this.sessions.delete(sessionId);
  }

  /** Revoke all sessions matching a back-channel logout sid or sub. */
  deleteSessionsBySidOrSub(sid: string | null, sub: string | null): number {
    if (!sid && !sub) return 0;
    let removed = 0;
    for (const [id, s] of this.sessions) {
      if ((sid && s.user.sid === sid) || (sub && s.user.sub === sub)) {
        this.sessions.delete(id);
        removed++;
      }
    }
    return removed;
  }

  verifyCsrf(session: SessionRecord, headerValue: string | string[] | undefined): boolean {
    return typeof headerValue === 'string' && headerValue.length > 0 && equalSecret(session.csrfToken, headerValue);
  }

  /** Strict audience-isolated accessor. Structurally prevents forwarding a Core token
   * to Backend or a Backend token to Core. */
  getServiceToken(session: SessionRecord, slot: AudienceSlot, skewMs = 5_000): AudienceToken | null {
    const current = this.now();
    if (slot === 'core') {
      const token = session.coreToken;
      if (!token || token.audience !== this.coreAudience || token.expiresAtMs <= current + skewMs) return null;
      return token;
    }
    if (!this.backendAudience || this.backendAudience === this.coreAudience) return null;
    const token = session.backendToken;
    if (!token || token.audience !== this.backendAudience || token.audience === this.coreAudience || token.expiresAtMs <= current + skewMs) return null;
    return token;
  }

  clearSessionCookieHeader(): string {
    return this.formatCookie(this.sessionCookieName, '', 0);
  }

  clearTxCookieHeader(): string {
    return this.formatCookie(this.txCookieName, '', 0);
  }

  private formatCookie(name: string, value: string, maxAgeSec: number): string {
    const parts = [`${name}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${Math.max(0, maxAgeSec)}`];
    if (this.secureCookie) parts.push('Secure');
    return parts.join('; ');
  }

  /** Safe browser projection: zero raw OIDC tokens, refresh tokens, or secrets. */
  summarize(session: SessionRecord | null, securityState: 'ready' | 'unavailable' | 'unconfigured', authConfigured = true): PublicSessionSummary {
    const coreToken = session ? this.getServiceToken(session, 'core', 0) : null;
    const backendToken = session ? this.getServiceToken(session, 'backend', 0) : null;
    const backendConfigured = this.backendAudience !== null;
    return {
      auth_configured: authConfigured,
      authenticated: session !== null,
      security_state: securityState,
      user: session ? {
        sub: session.user.sub,
        preferred_username: session.user.preferredUsername,
        name: session.user.name,
        acr: session.user.acr,
      } : null,
      csrf_token: session ? session.csrfToken : null,
      scopes: coreToken ? [...coreToken.scopes] : [],
      audiences: {
        core: {
          configured: authConfigured,
          available: coreToken !== null,
          expires_at: coreToken ? new Date(coreToken.expiresAtMs).toISOString() : null,
          scopes: coreToken ? [...coreToken.scopes] : [],
          ...(coreToken ? {} : { reason: session ? 'core_token_expired_or_missing' : 'unauthenticated' }),
        },
        backend: {
          configured: backendConfigured,
          available: backendToken !== null,
          expires_at: backendToken ? new Date(backendToken.expiresAtMs).toISOString() : null,
          scopes: backendToken ? [...backendToken.scopes] : [],
          ...(backendToken ? {} : {
            reason: backendConfigured
              ? (session ? (session.backendUnavailableReason ?? 'backend_token_not_issued') : 'unauthenticated')
              : 'backend_audience_contract_pending',
          }),
        },
      },
      expires_at: session ? new Date(Math.min(session.absoluteExpiresAtMs, session.lastSeenAtMs + this.idleTimeoutMs)).toISOString() : null,
    };
  }
}
