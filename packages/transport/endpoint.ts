import { isIP } from 'node:net';
import { createPrivateKey, X509Certificate } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';

export type NetworkMode = 'native' | 'bridge' | 'none';
export const maxEndpointLength = 512;
export const maxCABytes = 4096;
export const maxCABundleBytes = 65536;
export const maxTlsKeyBytes = 16384;
export class EndpointError extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.code = code; }
}
function reject(code: string): never { throw new EndpointError(code); }
export function networkMode(env: NodeJS.ProcessEnv = process.env): NetworkMode {
  if (env.BOOELUO_GATEWAY_CONTAINER !== '1') return 'native';
  const mode = env.BOOELUO_GATEWAY_NETWORK_MODE;
  if (mode === 'host') reject('endpoint_host_network_unsupported');
  return mode === 'none' ? 'none' : 'bridge';
}
export function privateIPv4(address: string): boolean {
  const [a,b] = address.split('.').map(Number);
  return a === 10 || (a === 172 && b !== undefined && b >= 16 && b <= 31) || (a === 192 && b === 168);
}
/** Conservative IPv4-only transport. Reject link-local, metadata, multicast,
 * unspecified, reserved, benchmarking and documentation ranges. Loopback
 * is allowed only for the explicit local endpoint, never via a DNS alias.
 * HTTPS to operator-selected RFC1918, CGNAT VPN and public IPs is supported.
 */
export function permittedAddress(address: string, target: URL): boolean {
  if (isIP(address) !== 4) return false;
  const [a,b,c,d] = address.split('.').map(Number);
  if (a === undefined || b === undefined || c === undefined || d === undefined) return false;
  if (a === 127) return address === '127.0.0.1' && target.hostname === '127.0.0.1';
  if (a === 0 || a >= 224 || (a === 169 && b === 254) || (a === 100 && b === 100 && c === 100 && d === 200)
    || (a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 192 && b === 88 && c === 99)
    || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113)) return false;
  return target.protocol === 'https:' || (target.hostname === 'booeluo-api' && privateIPv4(address));
}
/** Syntax and identity normalization is independent of the deployment
 * network. Reject encoded authorities, userinfo, alternate numeric forms,
 * query/fragment, dot segments, paths, Unicode and IPv6 for this release.
 */
export function normalizeEndpoint(value: string, frontendPort = 0): URL {
  if (value.length > maxEndpointLength || value !== value.trim()) reject('invalid_backend_endpoint');
  const match = /^(https?):\/\/([a-z0-9.-]+)(?::([0-9]{1,5}))?\/?$/i.exec(value);
  if (!match?.[2]) reject('invalid_backend_endpoint');
  const rawHost = match[2].toLowerCase();
  if (rawHost.length > 253 || !rawHost.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) reject('invalid_backend_endpoint');
  let url: URL;
  try { url = new URL(value); } catch { reject('invalid_backend_endpoint'); }
  if (url.hostname !== rawHost) reject('invalid_backend_endpoint');
  if (rawHost === 'localhost') url.hostname = '127.0.0.1';
  const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
  if (port < 1 || port > 65535 || (url.hostname === '127.0.0.1' && port === frontendPort)) reject('invalid_backend_endpoint');
  if (url.protocol === 'http:' && url.hostname !== '127.0.0.1' && !(url.hostname === 'booeluo-api' && port === 8080)) reject('endpoint_https_required');
  if (['metadata','metadata.google.internal','instance-data','instance-data.ec2.internal'].includes(url.hostname) || url.hostname.endsWith('.localhost')) reject('endpoint_address_blocked');
  if (isIP(url.hostname) && !permittedAddress(url.hostname, url)) reject('endpoint_address_blocked');
  return url;
}
export function authorizeEndpoint(value: string, port: number, env: NodeJS.ProcessEnv = process.env): URL {
  const target = normalizeEndpoint(value, port);
  const mode = networkMode(env);
  if (mode === 'none') reject('endpoint_network_disabled');
  if (target.hostname === '127.0.0.1' && mode === 'bridge') reject('endpoint_loopback_unavailable');
  if (target.protocol === 'http:' && target.hostname === 'booeluo-api' && (mode !== 'bridge' || env.BOOELUO_GATEWAY_BACKEND_ENABLED !== '1')) reject('endpoint_container_network_required');
  return target;
}
export function normalizeCA(value: unknown): string {
  if (typeof value !== 'string' || Buffer.byteLength(value) > maxCABytes || !/^-----BEGIN CERTIFICATE-----\r?\n[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----\s*$/.test(value.trim())) reject('invalid_private_ca');
  try {
    const cert = new X509Certificate(value);
    if (!cert.ca) reject('invalid_private_ca');
    const pem = cert.toString();
    if (Buffer.byteLength(pem) > maxCABytes) reject('invalid_private_ca');
    return pem;
  } catch { reject('invalid_private_ca'); }
}
/** Validate a single- or multi-certificate PEM CA trust bundle (up to 64 KiB). */
export function normalizeCABundle(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || Buffer.byteLength(value, 'utf8') > maxCABundleBytes) reject('invalid_private_ca');
  const blocks = value.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
  if (!blocks || blocks.length === 0 || blocks.length > 16) reject('invalid_private_ca');
  const stripped = value.replace(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g, '').trim();
  if (stripped.length > 0) reject('invalid_private_ca');
  const normalized: string[] = [];
  for (const block of blocks) {
    try {
      const cert = new X509Certificate(block);
      if (!cert.ca) reject('invalid_private_ca');
      normalized.push(cert.toString());
    } catch { reject('invalid_private_ca'); }
  }
  const bundle = normalized.join('\n');
  if (Buffer.byteLength(bundle, 'utf8') > maxCABundleBytes) reject('invalid_private_ca');
  return bundle;
}
export type ServiceUrlOptions = Readonly<{
  allowPathPrefix?: boolean;
  allowHttpLoopback?: boolean;
  frontendPort?: number;
}>;
/** Strict service URL normalization supporting HTTPS service origins and optional
 * fixed path prefixes (for example an OIDC issuer `/realms/booeluo`). Rejects
 * userinfo, query/fragment, dot segments, noncanonical IP literals and remote HTTP. */
export function normalizeServiceUrl(value: string, options: ServiceUrlOptions = {}): URL {
  if (value.length > maxEndpointLength || value !== value.trim()) reject('invalid_service_endpoint');
  const match = /^(https?):\/\/([a-z0-9.-]+)(?::([0-9]{1,5}))?(\/[A-Za-z0-9._~/-]*)?$/i.exec(value);
  if (!match?.[2]) reject('invalid_service_endpoint');
  const rawHost = match[2].toLowerCase();
  const rawPath = match[4] ?? '';
  if (!options.allowPathPrefix && rawPath && rawPath !== '/') reject('invalid_service_endpoint');
  if (rawPath.includes('//') || rawPath.split('/').some(seg => seg === '.' || seg === '..')) reject('invalid_service_endpoint');
  if (rawHost.length > 253 || !rawHost.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) reject('invalid_service_endpoint');
  let url: URL;
  try { url = new URL(value); } catch { reject('invalid_service_endpoint'); }
  if (url.hostname !== rawHost) reject('invalid_service_endpoint');
  if (rawHost === 'localhost') url.hostname = '127.0.0.1';
  const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
  const frontendPort = options.frontendPort ?? 0;
  if (port < 1 || port > 65535 || (url.hostname === '127.0.0.1' && port === frontendPort)) reject('invalid_service_endpoint');
  if (url.protocol === 'http:') {
    const loopbackAllowed = options.allowHttpLoopback !== false && url.hostname === '127.0.0.1';
    const aliasAllowed = url.hostname === 'booeluo-api' && port === 8080;
    if (!loopbackAllowed && !aliasAllowed) reject('endpoint_https_required');
  }
  if (['metadata','metadata.google.internal','instance-data','instance-data.ec2.internal'].includes(url.hostname) || url.hostname.endsWith('.localhost')) reject('endpoint_address_blocked');
  if (isIP(url.hostname) && !permittedAddress(url.hostname, url)) reject('endpoint_address_blocked');
  if (url.pathname.length > 1 && url.pathname.endsWith('/')) url.pathname = url.pathname.replace(/\/+$/, '');
  return url;
}
/** Validate an OIDC issuer or browser-facing endpoint without renaming its host.
 * The issuer is compared as an exact string, and `localhost` and `127.0.0.1` are
 * different cookie hosts, so the transport's localhost rewrite must not apply. */
export function normalizeBrowserUrl(value: string, options: ServiceUrlOptions = {}): URL {
  const url = normalizeServiceUrl(value, options);
  if (new URL(value).hostname === 'localhost') url.hostname = 'localhost';
  return url;
}
/** Explicit mesh/egress HTTP proxy validation. Rejects userinfo, paths and disallowed addresses. */
export function normalizeProxyUrl(value: string, frontendPort = 0): URL {
  const url = normalizeServiceUrl(value, { allowPathPrefix: false, allowHttpLoopback: true, frontendPort });
  if (url.protocol === 'http:' && url.hostname !== '127.0.0.1') reject('proxy_https_or_loopback_required');
  return url;
}
function withinRoot(root: string, candidate: string): boolean {
  const rel = path.relative(root, candidate);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}
export function readSecretMaterialFile(value: string, root: string, maxBytes: number, allowContainerPaths = false): string {
  if (!value || !value.trim() || value.length > 1024 || /[\u0000-\u001f\u007f]/.test(value)) reject('invalid_secret_path');
  const resolved = path.resolve(root, value);
  const absRoot = path.resolve(root);
  if (!allowContainerPaths && withinRoot(absRoot, resolved)) reject('secret_path_inside_checkout');
  let st;
  try { st = lstatSync(resolved); } catch { reject('secret_file_missing'); }
  if (!st.isFile() || st.isSymbolicLink() || st.size === 0 || st.size > maxBytes) reject('invalid_secret_file');
  if (!allowContainerPaths && withinRoot(realpathSync(absRoot), realpathSync(resolved))) reject('secret_path_inside_checkout');
  return readFileSync(resolved, 'utf8');
}
export type TlsMaterial = Readonly<{
  caPem?: string | null;
  certPem?: string | null;
  keyPem?: string | null;
  proxyUrl?: URL | null;
}>;
export function loadTlsMaterial(paths: { caFile?: string | undefined; certFile?: string | undefined; keyFile?: string | undefined; proxyUrl?: string | undefined }, root: string, allowContainerPaths = false, frontendPort = 0): TlsMaterial {
  if ((paths.certFile && !paths.keyFile) || (!paths.certFile && paths.keyFile)) reject('incomplete_mtls_material');
  const caPem = paths.caFile ? normalizeCABundle(readSecretMaterialFile(paths.caFile, root, maxCABundleBytes, allowContainerPaths)) : null;
  let certPem: string | null = null;
  let keyPem: string | null = null;
  if (paths.certFile && paths.keyFile) {
    const rawCert = readSecretMaterialFile(paths.certFile, root, maxCABundleBytes, allowContainerPaths);
    const rawKey = readSecretMaterialFile(paths.keyFile, root, maxTlsKeyBytes, allowContainerPaths);
    try { new X509Certificate(rawCert); } catch { reject('invalid_mtls_certificate'); }
    try { createPrivateKey(rawKey); } catch { reject('invalid_mtls_key'); }
    certPem = rawCert;
    keyPem = rawKey;
  }
  const proxyUrl = paths.proxyUrl ? normalizeProxyUrl(paths.proxyUrl, frontendPort) : null;
  return { caPem, certPem, keyPem, proxyUrl };
}
