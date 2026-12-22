import { loadTlsMaterial, normalizeServiceUrl, readSecretMaterialFile, type TlsMaterial } from '../../packages/transport/endpoint.ts';
import type { OidcClientConfig } from '../../packages/auth/oidc.ts';

export type TrustedProxyMode = 'none' | 'caddy-unix-socket' | 'loopback-proxy';
export type ServiceTargetConfig = Readonly<{
  url: URL;
  tls: TlsMaterial;
}>;
export type BffConfig = Readonly<{
  publicOrigin: URL;
  trustedProxyMode: TrustedProxyMode;
  core: ServiceTargetConfig | null;
  backend: ServiceTargetConfig | null;
  oidc: OidcClientConfig | null;
  sessionIdleTimeoutMs: number;
  sessionAbsoluteTimeoutMs: number;
  adminWritesEnabled: boolean;
}>;

function trimEnv(env: NodeJS.ProcessEnv, key: string): string | undefined {
  const value = env[key]?.trim();
  return value ? value : undefined;
}

function parsePositiveInt(raw: string | undefined, fallback: number, min: number, max: number, name: string): number {
  if (raw === undefined) return fallback;
  if (!/^[1-9][0-9]{0,7}$/.test(raw)) throw new Error(`${name} must be a positive integer.`);
  const n = Number(raw);
  if (n < min || n > max) throw new Error(`${name} must be between ${min} and ${max}.`);
  return n;
}

export function normalizePublicOrigin(value: string): URL {
  const url = normalizeServiceUrl(value, { allowPathPrefix: false, allowHttpLoopback: true });
  return new URL(url.origin);
}

/** Parse optional multi-service BFF configuration from environment variables.
 * Returns null when neither OIDC Security nor Core is configured (preserving
 * existing standalone local/vault Live Mode unchanged). */
export function loadBffConfig(
  port: number,
  root: string,
  env: NodeJS.ProcessEnv = process.env,
): BffConfig | null {
  const coreRaw = trimEnv(env, 'BOOELUO_CORE_URL');
  const securityIssuer = trimEnv(env, 'BOOELUO_SECURITY_ISSUER');
  const backendRaw = trimEnv(env, 'BOOELUO_BACKEND_URL');
  if (!coreRaw && !securityIssuer && !backendRaw) return null;

  const container = env.BOOELUO_GATEWAY_CONTAINER === '1';
  const proxyModeRaw = trimEnv(env, 'BOOELUO_TRUSTED_PROXY_MODE') ?? (container ? 'caddy-unix-socket' : 'none');
  if (proxyModeRaw !== 'none' && proxyModeRaw !== 'caddy-unix-socket' && proxyModeRaw !== 'loopback-proxy') {
    throw new Error('BOOELUO_TRUSTED_PROXY_MODE must be none, caddy-unix-socket, or loopback-proxy.');
  }
  const publicOriginRaw = trimEnv(env, 'BOOELUO_PUBLIC_ORIGIN')
    ?? `http://${trimEnv(env, 'BOOELUO_WEB_PUBLIC_HOST') ?? '127.0.0.1'}:${port}`;
  const publicOrigin = normalizePublicOrigin(publicOriginRaw);

  const sharedCa = trimEnv(env, 'BOOELUO_TLS_CA_FILE');
  const sharedCert = trimEnv(env, 'BOOELUO_TLS_CERT_FILE');
  const sharedKey = trimEnv(env, 'BOOELUO_TLS_KEY_FILE');
  const sharedProxy = trimEnv(env, 'BOOELUO_EGRESS_PROXY_URL');

  const tlsFor = (prefix: 'CORE' | 'BACKEND' | 'SECURITY'): TlsMaterial => loadTlsMaterial({
    ...(trimEnv(env, `BOOELUO_${prefix}_CA_FILE`) ?? sharedCa ? { caFile: trimEnv(env, `BOOELUO_${prefix}_CA_FILE`) ?? sharedCa } : {}),
    ...(trimEnv(env, `BOOELUO_${prefix}_TLS_CERT_FILE`) ?? sharedCert ? { certFile: trimEnv(env, `BOOELUO_${prefix}_TLS_CERT_FILE`) ?? sharedCert } : {}),
    ...(trimEnv(env, `BOOELUO_${prefix}_TLS_KEY_FILE`) ?? sharedKey ? { keyFile: trimEnv(env, `BOOELUO_${prefix}_TLS_KEY_FILE`) ?? sharedKey } : {}),
    ...(trimEnv(env, `BOOELUO_${prefix}_PROXY_URL`) ?? sharedProxy ? { proxyUrl: trimEnv(env, `BOOELUO_${prefix}_PROXY_URL`) ?? sharedProxy } : {}),
  }, root, container, port);

  const core: ServiceTargetConfig | null = coreRaw
    ? { url: normalizeServiceUrl(coreRaw, { allowPathPrefix: false, allowHttpLoopback: true, frontendPort: port }), tls: tlsFor('CORE') }
    : null;
  const backend: ServiceTargetConfig | null = backendRaw
    ? { url: normalizeServiceUrl(backendRaw, { allowPathPrefix: false, allowHttpLoopback: true, frontendPort: port }), tls: tlsFor('BACKEND') }
    : null;

  let oidc: OidcClientConfig | null = null;
  if (securityIssuer) {
    const clientId = trimEnv(env, 'BOOELUO_OIDC_CLIENT_ID');
    if (!clientId || !/^[A-Za-z0-9._-]{1,128}$/.test(clientId)) {
      throw new Error('BOOELUO_OIDC_CLIENT_ID is required when BOOELUO_SECURITY_ISSUER is set.');
    }
    const secretFile = trimEnv(env, 'BOOELUO_OIDC_CLIENT_SECRET_FILE');
    const clientSecret = secretFile ? readSecretMaterialFile(secretFile, root, 4096, container).trim() : null;
    if (secretFile && (!clientSecret || !/^[\x21-\x7e]{1,1024}$/.test(clientSecret))) {
      throw new Error('BOOELUO_OIDC_CLIENT_SECRET_FILE contains an invalid client secret.');
    }
    const redirectUriRaw = trimEnv(env, 'BOOELUO_OIDC_REDIRECT_URI') ?? `${publicOrigin.origin}/auth/callback`;
    const redirectUrl = normalizeServiceUrl(redirectUriRaw, { allowPathPrefix: true, allowHttpLoopback: true });
    if (redirectUrl.origin !== publicOrigin.origin || redirectUrl.pathname !== '/auth/callback') {
      throw new Error('BOOELUO_OIDC_REDIRECT_URI must match the frontend public origin /auth/callback.');
    }
    const coreAudience = trimEnv(env, 'BOOELUO_OIDC_CORE_AUDIENCE') ?? 'core-api';
    const backendAudience = trimEnv(env, 'BOOELUO_OIDC_BACKEND_AUDIENCE') ?? null;
    if (backendAudience !== null && backendAudience === coreAudience) {
      throw new Error('BOOELUO_OIDC_BACKEND_AUDIENCE must be distinct from BOOELUO_OIDC_CORE_AUDIENCE.');
    }
    const scopesRaw = trimEnv(env, 'BOOELUO_OIDC_SCOPES') ?? 'openid core.registry.read core.registry.use';
    const scopes = scopesRaw.split(/\s+/).filter(Boolean);
    if (!scopes.includes('openid')) throw new Error('BOOELUO_OIDC_SCOPES must include openid.');
    const requireAtJwt = (trimEnv(env, 'BOOELUO_OIDC_REQUIRE_AT_JWT') ?? '1') === '1';
    const authEp = trimEnv(env, 'BOOELUO_SECURITY_AUTH_URL');
    const tokenEp = trimEnv(env, 'BOOELUO_SECURITY_TOKEN_URL');
    const jwksEp = trimEnv(env, 'BOOELUO_SECURITY_JWKS_URL');
    const endSessionEp = trimEnv(env, 'BOOELUO_SECURITY_END_SESSION_URL');
    const revEp = trimEnv(env, 'BOOELUO_SECURITY_REVOCATION_URL');
    const publicAuthEp = trimEnv(env, 'BOOELUO_SECURITY_PUBLIC_AUTH_URL');
    oidc = {
      issuer: normalizeServiceUrl(securityIssuer, { allowPathPrefix: true, allowHttpLoopback: true, frontendPort: port }).href,
      clientId,
      clientSecret,
      redirectUri: redirectUrl.href,
      postLogoutRedirectUri: publicOrigin.origin + '/posts',
      scopes,
      coreAudience,
      backendAudience,
      requireRfc9068AccessToken: requireAtJwt,
      publicAuthorizationEndpoint: publicAuthEp ?? null,
      ...(authEp || tokenEp || jwksEp || endSessionEp || revEp ? {
        explicitEndpoints: {
          ...(authEp ? { authorizationEndpoint: authEp } : {}),
          ...(tokenEp ? { tokenEndpoint: tokenEp } : {}),
          ...(jwksEp ? { jwksUri: jwksEp } : {}),
          ...(endSessionEp ? { endSessionEndpoint: endSessionEp } : {}),
          ...(revEp ? { revocationEndpoint: revEp } : {}),
        },
      } : {}),
      tls: tlsFor('SECURITY'),
      frontendPort: port,
    };
  }

  return {
    publicOrigin,
    trustedProxyMode: proxyModeRaw,
    core,
    backend,
    oidc,
    sessionIdleTimeoutMs: parsePositiveInt(trimEnv(env, 'BOOELUO_SESSION_IDLE_SECONDS'), 900, 60, 86400, 'BOOELUO_SESSION_IDLE_SECONDS') * 1000,
    sessionAbsoluteTimeoutMs: parsePositiveInt(trimEnv(env, 'BOOELUO_SESSION_MAX_SECONDS'), 7200, 300, 86400, 'BOOELUO_SESSION_MAX_SECONDS') * 1000,
    adminWritesEnabled: env.BOOELUO_WEB_ADMIN_WRITES === '1',
  };
}
