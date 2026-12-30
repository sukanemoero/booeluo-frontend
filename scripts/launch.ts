import { existsSync, lstatSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseConfig, type RuntimeConfig } from '../src/app/config.ts';
import { parseConfigYaml } from './config-yaml.ts';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const launchDefaults = {
  BOOELUO_GATEWAY_NETWORK_MODE: 'bridge', BOOELUO_CONTAINER_ENGINE: 'podman', BOOELUO_PODMAN_PROVIDER: 'podman-compose', BOOELUO_COMPOSE_CONFIG_FILE: 'builtin', BOOELUO_DEPLOY_MODE: 'live', BOOELUO_IMAGE_SOURCE: 'build', BOOELUO_STORAGE_DRIVER: 'sqlite', BOOELUO_STORAGE_TYPE: 'volume', BOOELUO_CRYPTO_PROVIDER: 'age', BOOELUO_KEY_PROVIDER: 'secret-file', BOOELUO_BACKEND_NETWORK: 'none', BOOELUO_WEB_IMAGE: 'unpublished', BOOELUO_GATEWAY_IMAGE: 'unpublished', BOOELUO_WEB_ADMIN_WRITES: '0',
  COMPOSE_PROJECT_NAME: 'booeluo-frontend', BOOELUO_WEB_IMAGE_TAG: '0.3.0-offline', BOOELUO_WEB_BIND_HOST: '127.0.0.1', BOOELUO_WEB_PUBLIC_HOST: 'auto', BOOELUO_WEB_HOST_PORT: '3000', BOOELUO_WEB_DEV_PORT: '5173', BOOELUO_WEB_CONFIG_FILE: './conf/frontend.yaml',
} as const;
/** Reject noncanonical numeric hosts before interpolating Compose/Caddy values. */
export function canonicalIPv4(value: string): boolean {
  const octets = value.split('.');
  return octets.length === 4 && octets.every(octet => /^(0|[1-9][0-9]{0,2})$/.test(octet) && Number(octet) <= 255);
}
export function publicHostAllowed(value: string): boolean {
  if (canonicalIPv4(value)) {
    const first = Number(value.split('.')[0]);
    return first > 0 && first <= 223;
  }
  if (/^[0-9.]+$/.test(value) || value.length > 253) return false;
  return value.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
}
export type LaunchKey = keyof typeof launchDefaults;
export type LaunchSettings = Record<LaunchKey, string>;
export function parseEnv(source: string): Partial<LaunchSettings> {
  if (Buffer.byteLength(source) > 16384) throw new Error('Launch .env exceeds 16 KiB.');
  const result: Partial<LaunchSettings> = {};
  for (const [index, original] of source.split(/\r?\n/).entries()) {
    const line = original.trim();
    if (!line || line.startsWith('#')) continue;
    const match = /^([A-Z][A-Z0-9_]*)=([^\r\n]*)$/.exec(line);
    if (!match?.[1] || match[2] === undefined || !(match[1] in launchDefaults)) throw new Error(`Invalid or unknown launch setting at line ${index + 1}.`);
    const key = match[1] as LaunchKey;
    if (key in result) throw new Error(`Duplicate launch setting at line ${index + 1}.`);
    const value = match[2].trim();
    if (!value || /[$'"`#;\u0000-\u001f]/.test(value)) throw new Error(`Only nonempty literal values are supported at line ${index + 1}.`);
    result[key] = value;
  }
  return result;
}
export function resolveLaunch(fileValues: Partial<LaunchSettings>, shell: Record<string, string | undefined>): LaunchSettings {
  const result: LaunchSettings = { ...launchDefaults, ...fileValues };
  for (const key of Object.keys(launchDefaults) as LaunchKey[]) if (shell[key] !== undefined) result[key] = shell[key];
  const choices = { BOOELUO_GATEWAY_NETWORK_MODE: ['bridge','none'], BOOELUO_CONTAINER_ENGINE: ['podman'], BOOELUO_PODMAN_PROVIDER: ['podman-compose'], BOOELUO_DEPLOY_MODE: ['live','offline'], BOOELUO_IMAGE_SOURCE: ['build','registry'], BOOELUO_STORAGE_DRIVER: ['sqlite'], BOOELUO_STORAGE_TYPE: ['volume','bind'], BOOELUO_CRYPTO_PROVIDER: ['age'], BOOELUO_KEY_PROVIDER: ['secret-file'], BOOELUO_WEB_ADMIN_WRITES: ['0','1'] } as const;
  for (const [key, allowed] of Object.entries(choices)) if (!(allowed as readonly string[]).includes(result[key as LaunchKey])) throw new Error('Unsupported deployment setting: ' + key);
  if (!/^(?:none|[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127})$/.test(result.BOOELUO_BACKEND_NETWORK)) throw new Error('Invalid backend network.');
  if (!/^booeluo-frontend(?:-[a-z0-9][a-z0-9_-]*)?$/.test(result.COMPOSE_PROJECT_NAME)) throw new Error('COMPOSE_PROJECT_NAME must use the isolated booeluo-frontend namespace.');
  if (!/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,63}$/.test(result.BOOELUO_WEB_IMAGE_TAG)) throw new Error('Invalid frontend image tag.');
  if (!canonicalIPv4(result.BOOELUO_WEB_BIND_HOST)) throw new Error('Web bind address must be canonical IPv4.');
  const firstOctet = Number(result.BOOELUO_WEB_BIND_HOST.split('.')[0]);
  if (result.BOOELUO_WEB_BIND_HOST !== '0.0.0.0' && (firstOctet === 0 || firstOctet >= 224)) throw new Error('Web bind address must be unicast IPv4 or 0.0.0.0.');
  if (result.BOOELUO_WEB_PUBLIC_HOST === 'auto') {
    if (result.BOOELUO_WEB_BIND_HOST === '0.0.0.0') throw new Error('Set BOOELUO_WEB_PUBLIC_HOST when binding 0.0.0.0.');
    result.BOOELUO_WEB_PUBLIC_HOST = result.BOOELUO_WEB_BIND_HOST;
  }
  if (!publicHostAllowed(result.BOOELUO_WEB_PUBLIC_HOST)) throw new Error('Invalid browser-visible BOOELUO_WEB_PUBLIC_HOST.');
  for (const key of ['BOOELUO_WEB_HOST_PORT', 'BOOELUO_WEB_DEV_PORT'] as const)
    if (!/^[1-9][0-9]{3,4}$/.test(result[key]) || Number(result[key]) < 1024 || Number(result[key]) > 65535) throw new Error(`Invalid ${key}; use 1024..65535.`);
  if (!result.BOOELUO_WEB_CONFIG_FILE || result.BOOELUO_WEB_CONFIG_FILE.length > 1024 || /[\u0000-\u001f]/.test(result.BOOELUO_WEB_CONFIG_FILE) || !/\.(?:json|yaml|yml)$/.test(result.BOOELUO_WEB_CONFIG_FILE)) throw new Error('Select a valid YAML or JSON configuration file.');
  return result;
}
export function loadLaunch(root = ROOT, shell: Record<string, string | undefined> = process.env): LaunchSettings {
  const envFile = path.join(root, '.env');
  const values = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};
  // Native dev/config checks ignore pre-migration container-only settings in an
  // existing local .env; container deployment still rejects docker and host mode strictly.
  if (shell.BOOELUO_GATEWAY_CONTAINER !== '1') {
    if (shell.BOOELUO_GATEWAY_NETWORK_MODE === undefined && (values.BOOELUO_GATEWAY_NETWORK_MODE === 'host' || values.BOOELUO_GATEWAY_NETWORK_MODE === 'auto')) values.BOOELUO_GATEWAY_NETWORK_MODE = 'bridge';
    if (shell.BOOELUO_CONTAINER_ENGINE === undefined && values.BOOELUO_CONTAINER_ENGINE === 'docker') values.BOOELUO_CONTAINER_ENGINE = 'podman';
    if (shell.BOOELUO_PODMAN_PROVIDER === undefined && values.BOOELUO_PODMAN_PROVIDER === 'docker-compose') values.BOOELUO_PODMAN_PROVIDER = 'podman-compose';
  }
  return resolveLaunch(values, shell);
}
export function configPath(settings: LaunchSettings, root = ROOT): string { return path.resolve(root, settings.BOOELUO_WEB_CONFIG_FILE); }
/** The command line, not a persisted setting, selects the data source. */
export function parseLaunchArgs(args: readonly string[]): boolean {
  if (args.length === 0) return false;
  if (args.length === 1 && args[0] === '--live') return true;
  throw new Error('Use no arguments for Offline Mode or --live for Live Mode.');
}
export type LaunchConfig = { config: RuntimeConfig; gatewayEnv: NodeJS.ProcessEnv };
/** Only the validated public config may reach the browser. The backend block is server-only. */
export function readLaunchConfig(settings: LaunchSettings, root = ROOT, shell: NodeJS.ProcessEnv = process.env, live = false): LaunchConfig {
  const file = configPath(settings, root);
  let source: string;
  try {
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 65536) throw new Error('Invalid config file.');
    source = readFileSync(file, 'utf8');
  } catch { throw new Error('The selected configuration must be an existing regular YAML or JSON file of at most 64 KiB.'); }
  let value: unknown;
  if (file.endsWith('.json')) {
    try { value = JSON.parse(source); } catch { throw new Error('Selected configuration is not valid JSON.'); }
  } else value = parseConfigYaml(source);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a configuration mapping.');
  const { backend, dataSource, ...publicValue } = value as Record<string, unknown>;
  // Validate legacy source configuration without treating it as launch authorization.
  if (dataSource && typeof dataSource === 'object' && (Object.hasOwn(dataSource, 'runtimeId') || Object.hasOwn(dataSource, 'bffAuth') || Object.hasOwn(dataSource, 'backendRoles') || Object.hasOwn(dataSource, 'coreConfigured'))) {
    throw new Error('Runtime metadata is generated by the launcher, not a source setting.');
  }
  const sourceConfig = parseConfig({ ...publicValue, dataSource: Object.hasOwn(value, 'dataSource') ? dataSource : { mode: 'offline' } });
  const gatewayEnv: NodeJS.ProcessEnv = { BOOELUO_WEB_PUBLIC_HOST: settings.BOOELUO_WEB_PUBLIC_HOST };
  const fields = { url: 'BOOELUO_API_URL', clientTokenFile: 'BOOELUO_API_CLIENT_TOKEN_FILE', adminTokenFile: 'BOOELUO_API_ADMIN_TOKEN_FILE' } as const;
  if (backend !== undefined) {
    if (file.endsWith('.json')) throw new Error('The private backend block is supported in YAML only; JSON remains a public-config format.');
    if (!backend || typeof backend !== 'object' || Array.isArray(backend)) throw new Error('Invalid configuration at backend: expected a mapping.');
    for (const [key, val] of Object.entries(backend)) {
      if (!Object.hasOwn(fields, key)) throw new Error('Invalid configuration at backend: unknown key.');
      if (typeof val !== 'string' || !val.trim() || val.length > 1024 || /[\u0000-\u001f\u007f]/.test(val)) throw new Error(`Invalid configuration at backend.${key}.`);
      gatewayEnv[fields[key as keyof typeof fields]] = val;
    }
  }
  const serverOnlyEnvKeys = [
    ...Object.values(fields),
    'BOOELUO_PUBLIC_ORIGIN', 'BOOELUO_BFF_PUBLIC_ORIGIN', 'BOOELUO_TRUSTED_PROXY_MODE', 'BOOELUO_GATEWAY_CONTAINER',
    'BOOELUO_BFF_LISTEN_MODE', 'BOOELUO_BFF_LISTEN_HOST', 'BOOELUO_BFF_LISTEN_PORT', 'BOOELUO_BFF_TLS_CERT_FILE', 'BOOELUO_BFF_TLS_KEY_FILE',
    'BOOELUO_CORE_MAX_UPLOAD_BYTES', 'BOOELUO_BACKEND_ROLES',
    'BOOELUO_CORE_URL', 'BOOELUO_CORE_BASE_URL', 'BOOELUO_CORE_CA_FILE', 'BOOELUO_CORE_TLS_CERT_FILE', 'BOOELUO_CORE_TLS_KEY_FILE', 'BOOELUO_CORE_PROXY_URL',
    'BOOELUO_BACKEND_URL', 'BOOELUO_BACKEND_BASE_URL', 'BOOELUO_BACKEND_CA_FILE', 'BOOELUO_BACKEND_TLS_CERT_FILE', 'BOOELUO_BACKEND_TLS_KEY_FILE', 'BOOELUO_BACKEND_PROXY_URL',
    'BOOELUO_SECURITY_ISSUER', 'BOOELUO_OIDC_ISSUER', 'BOOELUO_SECURITY_PUBLIC_AUTH_URL', 'BOOELUO_SECURITY_AUTH_URL', 'BOOELUO_SECURITY_TOKEN_URL',
    'BOOELUO_SECURITY_JWKS_URL', 'BOOELUO_SECURITY_END_SESSION_URL', 'BOOELUO_SECURITY_REVOCATION_URL',
    'BOOELUO_SECURITY_CA_FILE', 'BOOELUO_SECURITY_TLS_CERT_FILE', 'BOOELUO_SECURITY_TLS_KEY_FILE', 'BOOELUO_SECURITY_PROXY_URL',
    'BOOELUO_OIDC_CLIENT_ID', 'BOOELUO_OIDC_CLIENT_SECRET_FILE', 'BOOELUO_OIDC_REDIRECT_URI', 'BOOELUO_OIDC_SCOPES',
    'BOOELUO_OIDC_CORE_SCOPES', 'BOOELUO_OIDC_BACKEND_SCOPES',
    'BOOELUO_OIDC_CORE_AUDIENCE', 'BOOELUO_OIDC_BACKEND_AUDIENCE', 'BOOELUO_OIDC_REQUIRE_AT_JWT',
    'BOOELUO_TLS_CA_FILE', 'BOOELUO_TLS_CERT_FILE', 'BOOELUO_TLS_KEY_FILE', 'BOOELUO_EGRESS_PROXY_URL',
    'BOOELUO_PEER_CA_FILE', 'BOOELUO_PEER_CLIENT_CERT_FILE', 'BOOELUO_PEER_CLIENT_KEY_FILE',
    'BOOELUO_SESSION_IDLE_SECONDS', 'BOOELUO_SESSION_MAX_SECONDS',
  ] as const;
  for (const key of serverOnlyEnvKeys) if (shell[key] !== undefined) gatewayEnv[key] = shell[key];
  // Shell-only opt-in; never a public setting or root .env key.
  const adminWrites = shell.BOOELUO_WEB_ADMIN_WRITES;
  if (adminWrites !== undefined) {
    if (adminWrites !== '0' && adminWrites !== '1') throw new Error('BOOELUO_WEB_ADMIN_WRITES must be 0 or 1.');
    gatewayEnv.BOOELUO_WEB_ADMIN_WRITES = adminWrites;
  }
  return { config: parseConfig({ ...sourceConfig, dataSource: { mode: live ? 'live' : 'offline' } }), gatewayEnv };
}
export function readConfig(settings: LaunchSettings, root = ROOT): RuntimeConfig { return readLaunchConfig(settings, root).config; }
