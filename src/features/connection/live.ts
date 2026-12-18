import { validEndpoint } from '../../core/connection-endpoint.ts';
import type { JsonClient } from '../../infrastructure/http/client.ts';
import { array, bool, integer, invalidResponse, record, string, uuid } from '../../infrastructure/http/client.ts';
import type { ConnectionAPI, ConnectionSnapshot, ProbeState } from './contract.ts';

const path = '/v1/frontend/connection';
function optionalId(value: unknown): string | null { return value === null ? null : uuid(value); }
function probeState(value: unknown): ProbeState {
  if (value === 'accepted' || value === 'denied' || value === 'unavailable' || value === 'invalid_response' || value === 'not_configured' || value === 'not_checked' || value === 'not_applicable') return value;
  return invalidResponse();
}
export function readConnection(value: unknown): ConnectionSnapshot {
  const data = record(value);
  if (data.state !== 'locked' && data.state !== 'unlocked' && data.state !== 'uninitialized') return invalidResponse();
  const profiles = array(data.profiles).map(value => {
    const p = record(value), name = string(p.name), url = string(p.url);
    if (!name.trim() || name.length > 80 || !validEndpoint(url)) return invalidResponse();
    return { id: uuid(p.id), name, url, clientConfigured: bool(p.clientConfigured), adminConfigured: bool(p.adminConfigured), privateCA: bool(p.privateCA) };
  });
  if (profiles.length > 16) return invalidResponse();
  const revision = data.revision === null ? null : integer(data.revision);
  const keyProvider = data.keyProvider;
  if (keyProvider !== 'passphrase' && keyProvider !== 'secret-service' && keyProvider !== 'secret-file') return invalidResponse();
  const activeWrites = integer(data.activeWrites);
  if (activeWrites < 0) return invalidResponse();
  const networkMode = data.networkMode;
  if (networkMode !== 'native' && networkMode !== 'host' && networkMode !== 'bridge' && networkMode !== 'none') return invalidResponse();
  const result = { keyProvider, networkMode, state: data.state, revision, activeId: optionalId(data.activeId), runningId: optionalId(data.runningId), applyRequired: bool(data.applyRequired), activeWrites, uncertainWrites: bool(data.uncertainWrites), legacyAvailable: bool(data.legacyAvailable), recoveryRequired: bool(data.recoveryRequired), profiles } as const;
  if (data.probe === undefined) return result;
  const p = record(data.probe);
  const d = record(p.diagnostics);
  const reason = p.reason === null ? null : string(p.reason);
  if (reason !== null && !/^[-a-z0-9_]{1,80}$/.test(reason)) return invalidResponse();
  return { ...result, probe: { id: uuid(p.id), health: probeState(p.health), client: probeState(p.client), admin: probeState(p.admin), diagnostics: { policy: probeState(d.policy), dns: probeState(d.dns), tcp: probeState(d.tcp), tls: probeState(d.tls) }, reason } };
}
export function createConnectionAPI(http: JsonClient): ConnectionAPI {
  return { async read() { return readConnection(await http.get(path)); }, async mutate(action) { return readConnection(await http.post(path, action)); } };
}
