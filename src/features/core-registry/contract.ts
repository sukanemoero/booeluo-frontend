import type { CapabilityDefinition } from '../../core/capabilities.ts';
import type { RequestContext } from '../../core/contracts.ts';

export type CoreResourceKind = 'connection' | 'model' | 'profile' | 'strategy';
export type CoreResourceState = 'draft' | 'active' | 'archived';
export type CorePermission = 'view' | 'use' | 'edit' | 'delete' | 'share' | 'manage';
export type CoreCapabilities = Readonly<{
  version: '1';
  authenticationConfigured: boolean;
  resourceRegistry: boolean;
  registrySnapshots: boolean;
  serviceDelegation: boolean;
  ingestion: boolean;
  registryBearerWrites?: boolean;
  registryAclApi?: boolean;
  libraryApi?: boolean;
  executionAuthzCheck?: boolean;
  personalAnalysisProfile?: boolean;
  personalSearchProfile?: boolean;
}>;
export type CoreResource = Readonly<{
  id: number;
  kind: CoreResourceKind;
  name: string;
  state: CoreResourceState;
  generation: number;
  activeRevisionId: number | null;
  credentialRef?: string | null;
  workflowContract?: string | null;
  archivedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}>;
export type CoreRevisionSummary = Readonly<{
  id: number;
  resourceId: number;
  state: string;
  isActive?: boolean;
  createdBy?: string | null;
  createdAt: string | null;
}>;
export type CoreRevisionDetail = Readonly<{
  id: number;
  resourceId: number;
  kind: CoreResourceKind;
  createdAt: string | null;
  settings: Readonly<Record<string, unknown>>;
  dependencyId: number | null;
  bindings: readonly Readonly<Record<string, unknown>>[];
}>;
export type CoreResolution = Readonly<{
  resourceId: number;
  revisionId: number;
  kind: CoreResourceKind;
}>;
export type CoreGrantEntry = Readonly<{
  id: number;
  principalType: 'user' | 'group';
  principalId: number;
  principalName: string | null;
  permission: CorePermission;
}>;
export type CorePermissionsList = Readonly<{
  resourceId: number;
  ownerId: number;
  ownerName: string | null;
  generation: number;
  items: readonly CoreGrantEntry[];
  next: string | null;
}>;
export type CoreDependencyPermission = Readonly<{
  resourceId: number | null;
  revisionId: number | null;
  kind: CoreResourceKind;
  name: string | null;
  archived: boolean;
  targetCanUse: boolean;
  visible: boolean;
}>;
export type CoreEffectivePermissions = Readonly<{
  resourceId: number;
  userId: number;
  active: boolean;
  isOwner: boolean;
  effectivePermissions: readonly CorePermission[];
  provenance: Readonly<Record<string, readonly string[]>>;
  dependencies: readonly CoreDependencyPermission[];
}>;
export type CorePrincipal = Readonly<{
  type: 'user' | 'group';
  id: number;
  name: string;
}>;
export type CorePermissionOp = Readonly<{
  action: 'grant' | 'revoke';
  permission: CorePermission;
  user_id?: number;
  group_id?: number;
}>;
export type PersonalProfileSelection = Readonly<{resourceId:number;revisionId:number;name:string}>;
export type PersonalAnalysisProfile = Readonly<{generation:number}> &
  (Readonly<{state:'ready';profile:PersonalProfileSelection}> |
   Readonly<{state:'unset'|'stale'|'unavailable';profile:null}>);

export type CoreRuntimeStatus = Readonly<{
  resourceId:number;revisionId:number;kind:CoreResourceKind;checkedAt:string;connectionCount:number;
  registry:'valid';
  adapter:'compatible'|'unsupported'|'role_not_selected';
  destination:'allowed'|'blocked';
  credential:'not_required'|'metadata_available'|'unavailable'|'unpinned'|'missing';
  budget:'configured'|'no_paid_capacity'|'unavailable'|'attempts_exhausted'|'missing';
  transportProbe:'not_probed'|'blocked'|'not_operator_approved'|'custom_tls_not_probed'|'rate_limited'|'unreachable'|'tcp_reachable'|'system_tls_failed'|'system_tls_reachable';
  observation:Readonly<{state:'not_observed'|'unavailable'|'dispatched'|'succeeded'|'failed'|'unknown'|'not_sent';observedAt:string|null;httpStatus:number|null}>;
}>;
export type OperatorBudgetAccount = Readonly<{
  accountId: string;
  monthlyCapUsd: number;
  dailyCapUsd: number | null;
  maxAttemptsPerDay: number;
  spentMonthlyUsd: number;
  spentDailyUsd: number;
  reservedUsd: number;
  attemptsToday: number;
  unresolvedCount: number;
  updatedAt: string | null;
}>;
export type CoreSearchHit = Readonly<{
  postId: number;
  assetId: string;
  distance: number | null;
  rerankScore: number | null;
  rerankRank: number | null;
  rank: number;
}>;
export type CoreSearchResponse = Readonly<{
  profileId: number;
  profileRevisionId: number;
  mode: string;
  targetRepresentation: string;
  vectorSpaceKey: string;
  rerankApplied: boolean;
  rerankFallback: boolean;
  rerankError: string | null;
  items: readonly CoreSearchHit[];
}>;
export type CoreGraphNode = Readonly<{
  postId: number;
  assetId: string;
  x: number;
  y: number;
  isOrigin: boolean;
}>;
export type CoreGraphEdge = Readonly<{
  sourcePostId: number;
  targetPostId: number;
  distance: number;
}>;
export type CoreGraphResponse = Readonly<{
  originPostId: number;
  vectorSpaceKey: string;
  nodes: readonly CoreGraphNode[];
  edges: readonly CoreGraphEdge[];
}>;
export interface CoreRegistryAPI {
  getRuntimeStatus?(resourceId:number,revisionId:number,context?:RequestContext):Promise<CoreRuntimeStatus>;
  probeRuntimeTransport?(resourceId:number,revisionId:number,context?:RequestContext):Promise<CoreRuntimeStatus>;
  getPersonalAnalysisProfile?(context?:RequestContext):Promise<PersonalAnalysisProfile>;
  setPersonalAnalysisProfile?(generation:number,profile:PersonalProfileSelection|null,context?:RequestContext):Promise<PersonalAnalysisProfile>;
  getPersonalSearchProfile?(context?:RequestContext):Promise<PersonalAnalysisProfile>;
  setPersonalSearchProfile?(generation:number,profile:PersonalProfileSelection|null,context?:RequestContext):Promise<PersonalAnalysisProfile>;
  runCoreSearch?(input: {
    profile_id: number;
    profile_revision_id?: number;
    mode: 'stored_vector' | 'text_query' | 'image_query';
    query_text?: string;
    source_post_id?: number;
    top_k?: number;
    rerank?: boolean;
    rerank_candidates?: number;
    rerank_return?: number;
  }, context?: RequestContext): Promise<CoreSearchResponse>;
  runCoreGraph?(input: { post_id: number; limit?: number; profile_id?: number; profile_revision_id?: number }, context?: RequestContext): Promise<CoreGraphResponse>;
  listOperatorBudgets?(context?: RequestContext): Promise<readonly OperatorBudgetAccount[]>;
  putOperatorBudget?(accountId: string, input: { monthly_cap_usd: number; daily_cap_usd?: number | null; max_attempts_per_day: number; note?: string }, context?: RequestContext): Promise<OperatorBudgetAccount>;
  getCapabilities(context?: RequestContext): Promise<CoreCapabilities>;
  getReadiness(context?: RequestContext): Promise<{ ready: boolean }>;
  listResources(query?: { kind?: CoreResourceKind; state?: CoreResourceState; workflow_contract?: 'analysis' | 'search'; q?: string; after?: string }, context?: RequestContext): Promise<{ items: readonly CoreResource[]; next: string | null; total?: number }>;
  getResource(id: number, context?: RequestContext): Promise<CoreResource>;
  listRevisions(id: number, query?: { after?: string; order?: 'asc' | 'desc' }, context?: RequestContext): Promise<{ items: readonly CoreRevisionSummary[]; next: string | null; total?: number }>;
  getRevision(id: number, revisionId: number, opts?: { view?: 'editor' }, context?: RequestContext): Promise<CoreRevisionDetail>;
  resolveActive(id: number, context?: RequestContext): Promise<CoreResolution>;
  createResource(input: { kind: CoreResourceKind; name: string; settings: Record<string, unknown>; dependency_id?: number | null; bindings?: Record<string, unknown>[] }, context?: RequestContext): Promise<CoreResource & { draftRevisionId: number }>;
  renameResource(id: number, input: { generation: number; name: string }, context?: RequestContext): Promise<CoreResource>;
  createRevision(id: number, input: { generation: number; settings: Record<string, unknown>; dependency_id?: number | null; bindings?: Record<string, unknown>[] }, context?: RequestContext): Promise<CoreResource & { draftRevisionId: number }>;
  activateRevision(id: number, input: { generation: number; revision_id: number }, context?: RequestContext): Promise<CoreResource>;
  archiveResource(id: number, input: { generation: number }, context?: RequestContext): Promise<CoreResource>;
  getPermissions(id: number, query?: { after?: string }, context?: RequestContext): Promise<CorePermissionsList>;
  getEffectivePermissions(id: number, userId?: number, context?: RequestContext): Promise<CoreEffectivePermissions>;
  patchPermissions(id: number, input: { generation: number; ops: CorePermissionOp[] }, context?: RequestContext): Promise<CoreResource>;
  searchPrincipals(query?: { q?: string; type?: 'user' | 'group' }, context?: RequestContext): Promise<readonly CorePrincipal[]>;
}

/** Explicit Core capabilities matching integrated application plane contract. */
export function coreRegistryCapabilities(configured: boolean): readonly CapabilityDefinition[] {
  return [
    { id: 'core.registry.read', label: 'Core Resource Registry 讀取', configured, implemented: configured, dependency: 'core' },
    { id: 'core.registry.write', label: 'Core Resource Registry 寫入', configured, implemented: configured, dependency: 'core' },
    { id: 'core.library.native', label: 'Core 圖庫直連 API', configured, implemented: configured, dependency: 'core' },
    { id: 'core.favorites.native', label: '個人收藏同步（待 Core 契約）', configured: false, implemented: false, dependency: 'core' },
  ];
}
