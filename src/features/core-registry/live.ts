import type { ManagedJsonClient, Query, WritableJsonClient } from '../../infrastructure/http/client.ts';
import { array, bool, integer, invalidResponse, record, string } from '../../infrastructure/http/client.ts';
import {
  mapCoreGraphResponse,
  mapCoreSearchResponse,
  mapOperatorBudgetDetail,
  mapOperatorBudgetSummary,
  serializeCoreGraphRequest,
  serializeCoreSearchRequest,
  serializeOperatorBudgetPutRequest,
} from './wire.ts';
import type {
  BuildInfo,
  CoreCapabilities,
  CoreGraphResponse,
  CoreRuntimeStatus,
  CoreSearchResponse,
  OperatorBudgetPutRequest,
  PersonalAnalysisProfile,
  PersonalProfileSelection,
  ResourceImpact,
  ResourceImpactAction,
  ResourceImpactItem,
  UserPreferences,
  CoreDependencyPermission,
  CoreEffectivePermissions,
  CoreGrantEntry,
  CorePermission,
  CorePermissionsList,
  CorePrincipal,
  CoreRegistryAPI,
  CoreResolution,
  CoreResource,
  CoreResourceKind,
  CoreResourceState,
  CoreRevisionDetail,
  CoreRevisionSummary,
} from './contract.ts';

const kinds: readonly CoreResourceKind[] = ['connection', 'model', 'profile', 'strategy'];
const states: readonly CoreResourceState[] = ['draft', 'active', 'archived'];
const perms: readonly CorePermission[] = ['view', 'use', 'edit', 'delete', 'share', 'manage'];

function parseKind(value: unknown): CoreResourceKind {
  const v = string(value);
  if (!kinds.includes(v as CoreResourceKind)) return invalidResponse();
  return v as CoreResourceKind;
}
function parsePerm(value: unknown): CorePermission {
  const v = string(value);
  if (!perms.includes(v as CorePermission)) return invalidResponse();
  return v as CorePermission;
}
function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}
function deriveState(r: Record<string, unknown>, activeRevisionId: number | null): CoreResourceState {
  if (typeof r.state === 'string' && states.includes(r.state as CoreResourceState)) {
    return r.state as CoreResourceState;
  }
  if (optionalString(r.archived_at)) return 'archived';
  if (activeRevisionId !== null) return 'active';
  return 'draft';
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
    state: deriveState(r, activeRevisionId),
    generation,
    activeRevisionId,
    ...(typeof r.credential_ref === 'string' && r.credential_ref.length > 0 ? { credentialRef: r.credential_ref } : r.credential_ref === null ? { credentialRef: null } : {}),
    ...(typeof r.workflow_contract === 'string' && r.workflow_contract.length > 0 ? { workflowContract: r.workflow_contract } : {}),
    archivedAt: optionalString(r.archived_at),
    ...(r.paused === undefined ? {} : { paused: bool(r.paused) }),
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
    ...(typeof r.is_active === 'boolean' ? { isActive: r.is_active } : {}),
    ...(typeof r.created_by === 'string' && r.created_by.length > 0 ? { createdBy: r.created_by } : {}),
    createdAt: optionalString(r.created_at),
  });
}
function mapRevisionDetail(raw: unknown): CoreRevisionDetail {
  const r = record(raw);
  return Object.freeze({
    id: integer(r.id),
    resourceId: integer(r.resource_id),
    kind: parseKind(r.kind),
    createdAt: optionalString(r.created_at),
    settings: Object.freeze({ ...(record(r.settings)) }),
    dependencyId: r.dependency_id === null || r.dependency_id === undefined ? null : integer(r.dependency_id),
    bindings: Object.freeze(Array.isArray(r.bindings) ? r.bindings.map(b => Object.freeze({ ...record(b) })) : []),
  });
}
export function mapUxFeatures(raw: unknown): Readonly<Record<string, boolean>> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return Object.freeze({});
  const out: Record<string, boolean> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'boolean') out[key] = value;
  }
  return Object.freeze(out);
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
    ...(typeof c.registry_bearer_writes === 'boolean' ? { registryBearerWrites: c.registry_bearer_writes } : {}),
    ...(typeof c.registry_acl_api === 'boolean' ? { registryAclApi: c.registry_acl_api } : {}),
    ...(typeof c.library_api === 'boolean' ? { libraryApi: c.library_api } : {}),
    ...(typeof c.execution_authz_check === 'boolean' ? { executionAuthzCheck: c.execution_authz_check } : {}),
    ...(typeof c.personal_analysis_profile === 'boolean' ? { personalAnalysisProfile: c.personal_analysis_profile } : {}),
    ...(typeof c.personal_search_profile === 'boolean' ? { personalSearchProfile: c.personal_search_profile } : {}),
    ...(c.ux_features !== undefined ? { uxFeatures: mapUxFeatures(c.ux_features) } : {}),
  });
}
export function mapUserPreferences(raw: unknown): UserPreferences {
  const r = record(raw);
  const generation = integer(r.generation);
  if (generation < 0) return invalidResponse();
  const displayName = r.display_name == null ? null : string(r.display_name);
  const avatarPostId = r.avatar_post_id == null ? null : integer(r.avatar_post_id);
  const theme = enumValue(r.theme, ['system', 'light', 'dark']);
  const density = enumValue(r.density, ['normal', 'compact', 'technical']);
  const ratingDisplay = enumValue(r.rating_display, ['show', 'conceal_high', 'conceal_unrated']);
  return Object.freeze({ generation, displayName, avatarPostId, theme, density, ratingDisplay });
}
export function mapBuildInfo(raw: unknown): BuildInfo {
  const r = record(raw);
  const nullableText = (v: unknown) => typeof v === 'string' && v.trim().length > 0 ? v.trim() : null;
  return Object.freeze({
    component: string(r.component),
    version: nullableText(r.version),
    commit: nullableText(r.commit),
    channel: nullableText(r.channel),
    builtAt: nullableText(r.built_at),
  });
}
export function mapResourceImpact(raw: unknown): ResourceImpact {
  const r = record(raw);
  const resourceId = integer(r.resource_id);
  const generation = integer(r.generation);
  const complete = bool(r.complete);
  const blocked = bool(r.blocked);
  const seen = new Set<number>();
  const affected: ResourceImpactItem[] = [];
  for (const entry of array(r.affected)) {
    const a = record(entry);
    const id = integer(a.resource_id);
    if (seen.has(id)) continue;
    seen.add(id);
    affected.push(Object.freeze({
      resourceId: id,
      revisionId: integer(a.revision_id),
      kind: parseKind(a.kind),
      name: string(a.name),
      depth: integer(a.depth),
    }));
  }
  return Object.freeze({ resourceId, generation, complete, blocked, affected: Object.freeze(affected) });
}

export function mapPersonalAnalysisProfile(raw:unknown):PersonalAnalysisProfile {
  const r=record(raw),generation=integer(r.generation);
  if(generation<0)return invalidResponse();
  if(r.state==='ready'){
    const p=record(r.profile),resourceId=integer(p.resource_id),revisionId=integer(p.revision_id),name=string(p.name);
    if(resourceId<1||revisionId<1||!name||name.length>120)return invalidResponse();
    return Object.freeze({generation,state:'ready',profile:Object.freeze({resourceId,revisionId,name})});
  }
  if((r.state!=='unset'&&r.state!=='stale'&&r.state!=='unavailable')||r.profile!==null)return invalidResponse();
  return Object.freeze({generation,state:r.state,profile:null});
}
function samePersonalProfile(a:PersonalProfileSelection,b:PersonalProfileSelection){
  return a.resourceId===b.resourceId&&a.revisionId===b.revisionId;
}

function enumValue<const T extends string>(value:unknown,values:readonly T[]):T{
  if(typeof value!=='string'||!values.includes(value as T))return invalidResponse();
  return value as T;
}
function runtimeTime(value:unknown):string{
  const v=string(value);
  if(v.length>40||!/^\d{4}-\d{2}-\d{2}T/.test(v)||!Number.isFinite(Date.parse(v)))return invalidResponse();
  return v;
}
function runtimePath(resourceId:number,revisionId:number,probe=false):string{
  if(!Number.isSafeInteger(resourceId)||resourceId<1||!Number.isSafeInteger(revisionId)||revisionId<1)return invalidResponse();
  return '/v1/core/resources/'+resourceId+'/revisions/'+revisionId+(probe?'/runtime-probe':'/runtime-status');
}
export function mapCoreRuntimeStatus(raw:unknown,resourceId:number,revisionId:number):CoreRuntimeStatus{
  const r=record(raw),o=record(r.observation);
  if(integer(r.resource_id)!==resourceId||integer(r.revision_id)!==revisionId)return invalidResponse();
  const count=integer(r.connection_count);
  if(count<1||count>16)return invalidResponse();
  const state=enumValue(o.state,['not_observed','unavailable','dispatched','succeeded','failed','unknown','not_sent']);
  const observedAt=o.observed_at===undefined?null:runtimeTime(o.observed_at);
  const httpStatus=o.http_status===undefined?null:integer(o.http_status);
  if((state==='not_observed'||state==='unavailable')?(observedAt!==null||httpStatus!==null):observedAt===null)return invalidResponse();
  if(httpStatus!==null&&(httpStatus<100||httpStatus>599))return invalidResponse();
  return Object.freeze({
    resourceId,revisionId,kind:parseKind(r.kind),checkedAt:runtimeTime(r.checked_at),connectionCount:count,
    registry:enumValue(r.registry,['valid']),
    adapter:enumValue(r.adapter,['compatible','unsupported','role_not_selected']),
    destination:enumValue(r.destination,['allowed','blocked']),
    credential:enumValue(r.credential,['not_required','metadata_available','unavailable','unpinned','missing']),
    budget:enumValue(r.budget,['configured','no_paid_capacity','unavailable','attempts_exhausted','missing']),
    transportProbe:enumValue(r.transport_probe,['not_probed','blocked','not_operator_approved','custom_tls_not_probed','rate_limited','unreachable','tcp_reachable','system_tls_failed','system_tls_reachable']),
    observation:Object.freeze({state,observedAt,httpStatus})
  });
}

/** Typed Core Registry client supporting reads, Bearer writes, ACL, and directory lookup. */
export function createLiveCoreRegistryAPI(http: WritableJsonClient & Partial<Pick<ManagedJsonClient, 'put'>>): CoreRegistryAPI {
  return {
    async getRuntimeStatus(resourceId,revisionId,context){
      return mapCoreRuntimeStatus(await http.get(runtimePath(resourceId,revisionId),undefined,context),resourceId,revisionId);
    },
    async probeRuntimeTransport(resourceId,revisionId,context){
      const result=mapCoreRuntimeStatus(await http.post(runtimePath(resourceId,revisionId,true),undefined,context),resourceId,revisionId);
      if(result.kind!=='connection')return invalidResponse();
      return result;
    },
    async getPersonalAnalysisProfile(context) {
      return mapPersonalAnalysisProfile(await http.get('/core/v1/me/analysis-profile',undefined,context));
    },
    async setPersonalAnalysisProfile(generation,profile,context) {
      if(!Number.isSafeInteger(generation)||generation<0||
        (profile&&(!Number.isSafeInteger(profile.resourceId)||profile.resourceId<1||!Number.isSafeInteger(profile.revisionId)||profile.revisionId<1)))return invalidResponse();
      const saved=mapPersonalAnalysisProfile(await http.post('/core/v1/me/analysis-profile',{
        generation,resource_id:profile?.resourceId??null,revision_id:profile?.revisionId??null
      },context));
      if(saved.generation<generation||saved.generation>generation+1||
        (profile?(saved.state!=='ready'||!samePersonalProfile(saved.profile,profile)):saved.state!=='unset'))return invalidResponse();
      return saved;
    },
    async getPersonalSearchProfile(context) {
      return mapPersonalAnalysisProfile(await http.get('/core/v1/me/search-profile',undefined,context));
    },
    async getPreferences(context) {
      return mapUserPreferences(await http.get('/core/v1/me/preferences', undefined, context));
    },
    async updatePreferences(generation, changes, context) {
      if (!Number.isSafeInteger(generation) || generation < 0) return invalidResponse();
      return mapUserPreferences(await http.post('/core/v1/me/preferences', { generation, changes }, context));
    },
    async getBuildInfo(context) {
      return mapBuildInfo(await http.get('/core/v1/build-info', undefined, context));
    },
    async getResourceImpact(id, action: ResourceImpactAction, revisionId, context) {
      const q: Query = { action, ...(revisionId !== undefined ? { revision_id: String(revisionId) } : {}) };
      return mapResourceImpact(await http.get(`/core/v1/resources/${id}/impact`, q, context));
    },
    async setPersonalSearchProfile(generation,profile,context) {
      if(!Number.isSafeInteger(generation)||generation<0||
        (profile&&(!Number.isSafeInteger(profile.resourceId)||profile.resourceId<1||!Number.isSafeInteger(profile.revisionId)||profile.revisionId<1)))return invalidResponse();
      const saved=mapPersonalAnalysisProfile(await http.post('/core/v1/me/search-profile',{
        generation,resource_id:profile?.resourceId??null,revision_id:profile?.revisionId??null
      },context));
      if(saved.generation<generation||saved.generation>generation+1||
        (profile?(saved.state!=='ready'||!samePersonalProfile(saved.profile,profile)):saved.state!=='unset'))return invalidResponse();
      return saved;
    },
    async runCoreSearch(input, context): Promise<CoreSearchResponse> {
      const payload = serializeCoreSearchRequest(input);
      const raw = await http.post('/v1/core/search', payload, context);
      return mapCoreSearchResponse(raw, input);
    },
    async runCoreGraph(input, context): Promise<CoreGraphResponse> {
      const payload = serializeCoreGraphRequest(input);
      const raw = await http.post('/v1/core/graph', payload, context);
      return mapCoreGraphResponse(raw, input);
    },
    async listOperatorBudgets(context) {
      const raw = record(await http.get('/v1/admin/budgets', undefined, context));
      return Object.freeze(array(raw.items).map(entry => mapOperatorBudgetSummary(entry)));
    },
    async getOperatorBudgetDetail(account, context) {
      const raw = await http.get(`/v1/admin/budgets/${encodeURIComponent(account)}`, undefined, context);
      return mapOperatorBudgetDetail(raw, account);
    },
    ...(http.put ? {
      async putOperatorBudget(account: string, input: OperatorBudgetPutRequest, context?: import('../../core/contracts.ts').RequestContext) {
        const payload = serializeOperatorBudgetPutRequest(input);
        const raw = await http.put!(`/v1/admin/budgets/${encodeURIComponent(account)}`, payload, context);
        return mapOperatorBudgetSummary(raw, account);
      },
    } : {}),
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
        ...(query?.workflow_contract ? { workflow_contract: query.workflow_contract } : {}),
        ...(query?.q ? { q: query.q } : {}),
        ...(query?.after ? { after: query.after } : {}),
      };
      const raw = record(await http.get('/core/v1/resources', q, context));
      const items = array(raw.items).map(mapResource);
      const next = raw.next === null ? null : string(raw.next);
      const total = typeof raw.total === 'number' && Number.isSafeInteger(raw.total) ? raw.total : undefined;
      return { items, next, ...(total !== undefined ? { total } : {}) };
    },
    async getResource(id, context) {
      return mapResource(await http.get(`/core/v1/resources/${id}`, undefined, context));
    },
    async listRevisions(id, query, context) {
      const q: Query = {
        ...(query?.after ? { after: query.after } : {}),
        ...(query?.order ? { order: query.order } : {}),
      };
      const raw = record(await http.get(`/core/v1/resources/${id}/revisions`, Object.keys(q).length ? q : undefined, context));
      const items = array(raw.items).map(entry => mapRevisionSummary(entry, id));
      const next = raw.next === null ? null : string(raw.next);
      const total = typeof raw.total === 'number' && Number.isSafeInteger(raw.total) ? raw.total : undefined;
      return { items, next, ...(total !== undefined ? { total } : {}) };
    },
    async getRevision(id, revisionId, opts, context) {
      const raw = await http.get(`/core/v1/resources/${id}/revisions/${revisionId}`, opts?.view ? { view: opts.view } : undefined, context);
      const revision = mapRevisionDetail(raw);
      if (revision.resourceId !== id || revision.id !== revisionId) return invalidResponse();
      return revision;
    },
    async resolveActive(id, context): Promise<CoreResolution> {
      const raw = record(await http.get(`/core/v1/resources/${id}/resolution`, undefined, context));
      return Object.freeze({
        resourceId: integer(raw.resource_id),
        revisionId: integer(raw.revision_id),
        kind: parseKind(raw.kind),
      });
    },
    async createResource(input, context) {
      const raw = record(await http.post('/core/v1/resources', input, context));
      return { ...mapResource(raw), draftRevisionId: integer(raw.draft_revision_id) };
    },
    async renameResource(id, input, context) {
      return mapResource(await http.patch(`/core/v1/resources/${id}`, input, context));
    },
    async createRevision(id, input, context) {
      const raw = record(await http.post(`/core/v1/resources/${id}/revisions`, input, context));
      return { ...mapResource(raw), draftRevisionId: integer(raw.draft_revision_id) };
    },
    async activateRevision(id, input, context) {
      const activated = mapResource(await http.post(`/core/v1/resources/${id}/activation`, input, context));
      if (activated.id !== id || activated.state !== 'active' || activated.activeRevisionId !== input.revision_id) return invalidResponse();
      return activated;
    },
    async setPaused(id, input, context) {
      const updated = mapResource(await http.post(`/core/v1/resources/${id}/pause-state`, input, context));
      if (updated.id !== id || updated.paused !== input.paused ||
          (updated.generation !== input.generation + 1 && updated.generation !== input.generation)) return invalidResponse();
      return updated;
    },
    async archiveResource(id, input, context) {
      return mapResource(await http.post(`/core/v1/resources/${id}/archive`, input, context));
    },
    async getPermissions(id, query, context): Promise<CorePermissionsList> {
      const raw = record(await http.get(`/core/v1/resources/${id}/permissions`, query?.after ? { after: query.after } : undefined, context));
      const items: CoreGrantEntry[] = array(raw.items).map(entry => {
        const g = record(entry);
        const pt = string(g.principal_type);
        if (pt !== 'user' && pt !== 'group') return invalidResponse();
        return Object.freeze({
          id: integer(g.id),
          principalType: pt,
          principalId: integer(g.principal_id),
          principalName: optionalString(g.principal_name),
          permission: parsePerm(g.permission),
        });
      });
      return Object.freeze({
        resourceId: integer(raw.resource_id),
        ownerId: integer(raw.owner_id),
        ownerName: optionalString(raw.owner_name),
        generation: integer(raw.generation),
        items: Object.freeze(items),
        next: raw.next === null ? null : string(raw.next),
      });
    },
    async getEffectivePermissions(id, userId, context): Promise<CoreEffectivePermissions> {
      const raw = record(await http.get(`/core/v1/resources/${id}/effective-permissions`, userId ? { user_id: String(userId) } : undefined, context));
      const provRaw = record(raw.provenance);
      const provenance: Record<string, readonly string[]> = {};
      for (const [k, v] of Object.entries(provRaw)) {
        provenance[k] = Object.freeze(array(v).map(string));
      }
      const deps: CoreDependencyPermission[] = array(raw.dependencies).map(entry => {
        const d = record(entry);
        return Object.freeze({
          resourceId: d.resource_id === null || d.resource_id === undefined ? null : integer(d.resource_id),
          revisionId: d.revision_id === null || d.revision_id === undefined ? null : integer(d.revision_id),
          kind: parseKind(d.kind),
          name: optionalString(d.name),
          archived: bool(d.archived),
          targetCanUse: bool(d.target_can_use),
          visible: bool(d.visible),
        });
      });
      return Object.freeze({
        resourceId: integer(raw.resource_id),
        userId: integer(raw.user_id),
        active: bool(raw.active),
        isOwner: bool(raw.is_owner),
        effectivePermissions: Object.freeze(array(raw.effective_permissions).map(parsePerm)),
        provenance: Object.freeze(provenance),
        dependencies: Object.freeze(deps),
      });
    },
    async patchPermissions(id, input, context) {
      return mapResource(await http.patch(`/core/v1/resources/${id}/permissions`, input, context));
    },
    async searchPrincipals(query, context): Promise<readonly CorePrincipal[]> {
      const q: Query = {
        ...(query?.q ? { q: query.q } : {}),
        ...(query?.type ? { type: query.type } : {}),
      };
      const raw = record(await http.get('/core/v1/principals', q, context));
      return Object.freeze(array(raw.items).map(entry => {
        const p = record(entry);
        const t = string(p.type);
        if (t !== 'user' && t !== 'group') return invalidResponse();
        return Object.freeze({ type: t, id: integer(p.id), name: string(p.name) });
      }));
    },
  };
}
