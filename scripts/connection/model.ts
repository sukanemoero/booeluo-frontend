import { randomUUID } from 'node:crypto';
import type { LocalConnection } from '../gateway.ts';
import { normalizeEndpoint, normalizeCA } from '../../packages/transport/endpoint.ts';

export type Profile = LocalConnection & { id: string; name: string };
export type VaultData = { version: 1; revision: number; activeId: string | null; profiles: Profile[] };
export const maxProfiles = 16;
export const emptyVault = (): VaultData => ({ version: 1, revision: 0, activeId: null, profiles: [] });
export class ConnectionError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, status = 400) { super(code); this.code = code; this.status = status; }
}
export function exact(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== keys.length || !keys.every(key => Object.hasOwn(value, key))) throw new ConnectionError('invalid_connection_input');
  return value as Record<string, unknown>;
}
export function profileName(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 80 || /[\u0000-\u001f\u007f]/.test(value)) throw new ConnectionError('invalid_profile_name');
  return value.trim();
}
export function profileId(value: unknown): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)) throw new ConnectionError('invalid_profile_id');
  return value;
}
export function token(value: unknown): string {
  if (typeof value !== 'string' || !/^[\x21-\x7e]{1,1024}$/.test(value)) throw new ConnectionError('invalid_connection_token');
  return value;
}
export function endpoint(value: unknown, frontendPort = 0): string {
  if (typeof value !== 'string') throw new ConnectionError('invalid_backend_endpoint');
  try { return normalizeEndpoint(value, frontendPort).origin; }
  catch (error) { throw new ConnectionError(error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : 'invalid_backend_endpoint'); }
}
export function decodeVault(bytes: Buffer): VaultData {
  if (bytes.byteLength > 65536) throw new ConnectionError('invalid_vault');
  const data = exact(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)), ['version', 'revision', 'activeId', 'profiles']);
  if (data.version !== 1 || typeof data.revision !== 'number' || !Number.isSafeInteger(data.revision) || data.revision < 0 || !Array.isArray(data.profiles) || data.profiles.length > maxProfiles) throw new ConnectionError('invalid_vault');
  const profiles = data.profiles.map(value => {
    const extended = !!value && typeof value === 'object' && Object.hasOwn(value, 'caPem');
    const p = exact(value, extended ? ['id', 'name', 'url', 'clientToken', 'adminToken', 'caPem'] : ['id', 'name', 'url', 'clientToken', 'adminToken']);
    const url = endpoint(p.url);
    const caPem = !extended || p.caPem === null ? null : normalizeCA(p.caPem);
    if (caPem && !url.startsWith('https://')) throw new ConnectionError('invalid_private_ca');
    return { id: profileId(p.id), name: profileName(p.name), url, clientToken: token(p.clientToken), adminToken: p.adminToken === null ? null : token(p.adminToken), caPem };
  });
  if (new Set(profiles.map(p => p.id)).size !== profiles.length) throw new ConnectionError('invalid_vault');
  const activeId = data.activeId === null ? null : profileId(data.activeId);
  if (activeId !== null && !profiles.some(p => p.id === activeId)) throw new ConnectionError('invalid_vault');
  return { version: 1, revision: data.revision, activeId, profiles };
}
export function findProfile(data: VaultData, id: unknown): Profile {
  const profile = data.profiles.find(p => p.id === profileId(id));
  if (!profile) throw new ConnectionError('connection_profile_not_found', 404);
  return profile;
}
export function nextRevision(data: VaultData): number {
  if (data.revision >= Number.MAX_SAFE_INTEGER) throw new ConnectionError('connection_revision_exhausted', 409);
  return data.revision + 1;
}
/** Never reuse a stored credential at a changed endpoint. */
export function editedProfile(data: VaultData, input: Record<string, unknown>, port: number): Profile {
  const previous = input.id === null ? null : findProfile(data, input.id);
  const url = endpoint(input.url, port);
  let caPem = previous?.url === url ? previous.caPem ?? null : null;
  if (Object.hasOwn(input, 'caMode')) {
    if (input.caMode === 'system' && input.caPem === null) caPem = null;
    else if (input.caMode === 'private' && url.startsWith('https://')) {
      try { caPem = input.caPem === null ? caPem : normalizeCA(input.caPem); }
      catch { throw new ConnectionError('invalid_private_ca'); }
      if (!caPem) throw new ConnectionError('invalid_private_ca');
    } else throw new ConnectionError('invalid_private_ca');
  }
  const changedDestination = previous !== null && (previous.url !== url || (previous.caPem ?? null) !== caPem);
  const name = profileName(input.name);
  if (typeof input.removeAdmin !== 'boolean' || (input.removeAdmin && input.adminToken !== null)) throw new ConnectionError('invalid_connection_input');
  if (!previous && data.profiles.length >= maxProfiles) throw new ConnectionError('connection_profile_limit');
  const clientToken = input.clientToken === null ? (changedDestination ? null : previous?.clientToken ?? null) : token(input.clientToken);
  if (!clientToken) throw new ConnectionError('connection_client_token_required');
  const adminToken = input.adminToken !== null ? token(input.adminToken) : input.removeAdmin || changedDestination ? null : previous?.adminToken ?? null;
  return { id: previous?.id ?? randomUUID(), name, url, clientToken, adminToken, caPem };
}
