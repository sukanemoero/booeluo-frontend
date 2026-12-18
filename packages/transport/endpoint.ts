import { isIP } from 'node:net';
import { X509Certificate } from 'node:crypto';

export type NetworkMode = 'native' | 'host' | 'bridge' | 'none';
export const maxEndpointLength = 512;
export const maxCABytes = 4096;
export class EndpointError extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.code = code; }
}
function reject(code: string): never { throw new EndpointError(code); }
export function networkMode(env: NodeJS.ProcessEnv = process.env): NetworkMode {
  if (env.BOOELUO_GATEWAY_CONTAINER !== '1') return 'native';
  const mode = env.BOOELUO_GATEWAY_NETWORK_MODE;
  return mode === 'host' || mode === 'none' ? mode : 'bridge';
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
