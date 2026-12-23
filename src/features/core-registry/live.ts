import type { HttpClient, Query } from '../../infrastructure/http/client.ts';
import { array, bool, integer, invalidResponse, record, string } from '../../infrastructure/http/client.ts';
import type { CoreCapabilities, CoreRegistryAPI, CoreResolution, CoreResource, CoreResourceKind, CoreResourceState, CoreRevisionSummary } from './contract.ts';

const kinds: readonly CoreResourceKind[] = ['provider', 'model', 'profile', 'strategy'];
const states: readonly CoreResourceState[] = ['draft', 'active', 'archived'];

function parseKind(value: unknown): CoreResourceKind {
  const v = string(value);
  if (!kinds.includes(v as CoreResourceKind)) return invalidResponse();
  return v as CoreResourceKind;
}
function parseState(value: unknown): CoreResourceState {
  const v = string(value);
  if (!states.includes(v as CoreResourceState)) return invalidResponse();
  return v as CoreResourceState;
}
function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}
function mapResource(raw: unknown): CoreResource {
  const r = record(raw);
  const id = integer(r.id);
  const generation = integer(r.generation);
  const activeRevisionId = r.active_revision_id === null || r.active_revision_id === undefined ? null : integer(r.active_revision_id);
  return Object.freeze({
    id,
    kind: parseKind(r.kind),
    name: string(r.name),
    state: parseState(r.state),
    generation,
    activeRevisionId,
    createdAt: optionalString(r.created_at),
    updatedAt: optionalString(r.updated_at),
  });
}
function mapRevisionSummary(raw: unknown, resourceId: number): CoreRevisionSummary {
  const r = record(raw);
  return Object.freeze({
    id: integer(r.id),
    resourceId: r.resource_id === undefined ? resourceId : integer(r.resource_id),
    state: optionalString(r.state) ?? 'recorded',
    createdAt: optionalString(r.created_at),
  });
}
export function mapCoreCapabilities(raw: unknown): CoreCapabilities {
  const c = record(raw);
  if (c.version !== '1') return invalidResponse();
  return Object.freeze({
    version: '1',
    authenticationConfigured: bool(c.authentication_configured),
    resourceRegistry: bool(c.resource_registry),
    registrySnapshots: bool(c.registry_snapshots),
    serviceDelegation: bool(c.service_delegation),
    ingestion: bool(c.ingestion),
  });
}

/** Strict typed Core OpenAPI 1.1.0 read client. Zero secrets or credential_ref projections. */
export function createLiveCoreRegistryAPI(http: HttpClient): CoreRegistryAPI {
  return {
    async getCapabilities(context) {
      return mapCoreCapabilities(await http.get('/core/v1/capabilities', undefined, context));
    },
    async getReadiness(context) {
      await http.get('/core/v1/readiness', undefined, context);
      return { ready: true };
    },
    async listResources(query, context) {
      const q: Query = {
        ...(query?.kind ? { kind: query.kind } : {}),
        ...(query?.state ? { state: query.state } : {}),
        ...(query?.q ? { q: query.q } : {}),
        ...(query?.after ? { after: query.after } : {}),
      };
      const raw = record(await http.get('/core/v1/resources', q, context));
      const items = array(raw.items).map(mapResource);
      const next = raw.next === null ? null : string(raw.next);
      return { items, next };
    },
    async getResource(id, context) {
      return mapResource(await http.get(`/core/v1/resources/${id}`, undefined, context));
    },
    async listRevisions(id, query, context) {
      const raw = record(await http.get(`/core/v1/resources/${id}/revisions`, query?.after ? { after: query.after } : undefined, context));
      const items = array(raw.items).map(entry => mapRevisionSummary(entry, id));
      const next = raw.next === null ? null : string(raw.next);
      return { items, next };
    },
    async resolveActive(id, context): Promise<CoreResolution> {
      const raw = record(await http.get(`/core/v1/resources/${id}/resolution`, undefined, context));
      return Object.freeze({
        resourceId: integer(raw.resource_id),
        revisionId: integer(raw.revision_id),
        kind: parseKind(raw.kind),
      });
    },
  };
}
