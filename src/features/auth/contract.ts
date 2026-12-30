import type { RequestContext, Unsubscribe } from '../../core/contracts.ts';
import { safeError } from '../../core/errors.ts';

export type AudienceAvailability = Readonly<{
  configured: boolean;
  available: boolean;
  expiresAt: string | null;
  scopes: readonly string[];
  reason: string | null;
}>;
export type AuthUserSummary = Readonly<{
  sub: string;
  preferredUsername: string | null;
  name: string | null;
  acr: string | null;
}>;
export type AuthSession = Readonly<{
  authConfigured: boolean;
  authenticated: boolean;
  securityState: 'ready' | 'unavailable' | 'unconfigured';
  user: AuthUserSummary | null;
  csrfToken: string | null;
  scopes: readonly string[];
  audiences: Readonly<{ core: AudienceAvailability; backend: AudienceAvailability }>;
  expiresAt: string | null;
}>;
export type AuthSnapshot = AuthSession & Readonly<{
  checking: boolean;
  error: string | null;
}>;
export type LogoutResult = Readonly<{
  loggedOut: boolean;
  endSessionUrl: string | null;
}>;
export interface AuthSessionAPI {
  readSession(context?: RequestContext): Promise<AuthSession>;
  refresh(context?: RequestContext): Promise<AuthSession>;
  logout(context?: RequestContext): Promise<LogoutResult>;
}

const emptyAudience = (reason: string): AudienceAvailability => Object.freeze({
  configured: false, available: false, expiresAt: null, scopes: Object.freeze([]), reason,
});

export function unconfiguredAuthSession(): AuthSession {
  return Object.freeze({
    authConfigured: false,
    authenticated: false,
    securityState: 'unconfigured',
    user: null,
    csrfToken: null,
    scopes: Object.freeze([]),
    audiences: Object.freeze({ core: emptyAudience('auth_not_configured'), backend: emptyAudience('auth_not_configured') }),
    expiresAt: null,
  });
}

/** App-scoped BFF auth session controller. Stores zero raw OIDC tokens;
 * retains only the non-secret session summary and in-memory CSRF token. */
export class AuthController {
  private value: AuthSnapshot;
  private listeners = new Set<() => void>();
  private generation = 0;
  private inflight: AbortController | null = null;
  private disposed = false;
  private readonly api: AuthSessionAPI | null;
  private readonly onSessionCleared: (() => void) | null;

  constructor(api: AuthSessionAPI | null, configured: boolean, onSessionCleared?: () => void) {
    this.api = api;
    this.onSessionCleared = onSessionCleared ?? null;
    this.value = Object.freeze({
      ...unconfiguredAuthSession(),
      authConfigured: configured,
      securityState: configured ? 'unavailable' : 'unconfigured',
      checking: configured,
      error: null,
    });
  }

  getSnapshot = (): AuthSnapshot => this.value;
  getCsrfToken = (): string | null => this.value.csrfToken;
  subscribe = (listener: () => void): Unsubscribe => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  loginHref(returnTo: string): string {
    const safe = returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/posts';
    return '/auth/login?return_to=' + encodeURIComponent(safe);
  }

  private publish(next: AuthSnapshot): void {
    const previousSub = this.value.user?.sub ?? null;
    const wasAuthenticated = this.value.authenticated;
    const nextSub = next.user?.sub ?? null;
    this.value = Object.freeze(next);
    if ((previousSub !== null && nextSub !== previousSub) || (wasAuthenticated && !next.authenticated)) {
      this.onSessionCleared?.();
    }
    for (const listener of this.listeners) listener();
  }

  async check(): Promise<void> {
    if (this.disposed || !this.api) return;
    this.inflight?.abort();
    const ctrl = new AbortController();
    this.inflight = ctrl;
    const gen = ++this.generation;
    this.publish({ ...this.value, checking: true, error: null });
    try {
      const session = await this.api.readSession({ signal: ctrl.signal });
      if (this.disposed || gen !== this.generation) return;
      this.publish({ ...session, checking: false, error: null });
    } catch (error) {
      if (this.disposed || gen !== this.generation) return;
      const err = safeError(error);
      this.publish({
        ...this.value,
        securityState: this.value.authConfigured ? 'unavailable' : 'unconfigured',
        checking: false,
        error: err.message,
      });
    } finally {
      if (this.inflight === ctrl) this.inflight = null;
    }
  }

  async refresh(): Promise<boolean> {
    if (this.disposed || !this.api || !this.value.authenticated) return false;
    this.inflight?.abort();
    this.inflight = null;
    const gen = ++this.generation;
    this.publish({ ...this.value, checking: true, error: null });
    try {
      const session = await this.api.refresh();
      if (this.disposed || gen !== this.generation) return false;
      this.publish({ ...session, checking: false, error: null });
      return true;
    } catch (error) {
      if (this.disposed || gen !== this.generation) return false;
      const err = safeError(error);
      const expired = err.code === 'unauthenticated';
      this.publish({
        ...(expired ? { ...unconfiguredAuthSession(), authConfigured: this.value.authConfigured, securityState: 'ready' as const } : this.value),
        checking: false,
        error: err.message,
      });
      return false;
    }
  }

  async logout(): Promise<LogoutResult> {
    if (this.disposed || !this.api) return { loggedOut: true, endSessionUrl: null };
    this.inflight?.abort();
    this.inflight = null;
    const gen = ++this.generation;
    this.publish({ ...this.value, checking: true, error: null });
    try {
      const result = await this.api.logout();
      if (!result.loggedOut) {
        if (!this.disposed && gen === this.generation) {
          this.publish({ ...this.value, checking: false, error: '尚未確認登出，請重新確認工作階段。' });
        }
        return result;
      }
      if (!this.disposed && gen === this.generation) {
        this.publish({
          ...unconfiguredAuthSession(),
          authConfigured: this.value.authConfigured,
          securityState: this.value.securityState,
          checking: false,
          error: null,
        });
      }
      return result;
    } catch (error) {
      if (!this.disposed && gen === this.generation) {
        this.publish({ ...this.value, checking: false, error: safeError(error).message });
      }
      return { loggedOut: false, endSessionUrl: null };
    }
  }

  dispose(): void {
    this.disposed = true;
    ++this.generation;
    this.inflight?.abort();
    this.inflight = null;
    this.listeners.clear();
  }
}
