import { invalidResponse } from '../../infrastructure/http/client.ts';
import type {
  CoreGraphRequest,
  CoreGraphResponse,
  CoreSearchRepresentation,
  CoreSearchRequest,
  CoreSearchResponse,
  CoreSearchStageMetrics,
  OperatorBudgetAccount,
  OperatorBudgetDetail,
  OperatorBudgetPutRequest,
} from './contract.ts';

export const CORE_SEARCH_REPRESENTATIONS: readonly CoreSearchRepresentation[] = [
  'embedding',
  'semantic',
  'affective',
  'subject',
  'region_embedding',
  'enriched',
];

const SEARCH_MODES = ['stored_vector', 'text_query', 'image_query'] as const;
const RERANK_POLICIES = ['required', 'optional'] as const;

function asObject(x: unknown): Record<string, unknown> {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return invalidResponse();
  return x as Record<string, unknown>;
}
function asArray(x: unknown): unknown[] {
  if (!Array.isArray(x)) return invalidResponse();
  return x;
}
function asInt(x: unknown, lo = 0, hi = Number.MAX_SAFE_INTEGER): number {
  if (typeof x !== 'number' || !Number.isSafeInteger(x) || x < lo || x > hi) return invalidResponse();
  return x;
}
function asFinite(x: unknown): number {
  if (typeof x !== 'number' || !Number.isFinite(x)) return invalidResponse();
  return x;
}
function asBool(x: unknown): boolean {
  if (typeof x !== 'boolean') return invalidResponse();
  return x;
}
function asNonEmptyString(x: unknown): string {
  if (typeof x !== 'string' || x.length === 0) return invalidResponse();
  return x;
}
function asChoice<const T extends string>(x: unknown, values: readonly T[]): T {
  if (typeof x !== 'string' || !values.includes(x as T)) return invalidResponse();
  return x as T;
}
export function isValidDecimalString(x: unknown): x is string {
  return typeof x === 'string' && /^\d+(?:\.\d+)?$/.test(x);
}
function asDecimal(x: unknown): string {
  if (!isValidDecimalString(x)) return invalidResponse();
  return x;
}
function restrictKeys(obj: Record<string, unknown>, allowed: readonly string[]): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) invalidResponse();
  }
}

export function serializeCoreSearchRequest(input: CoreSearchRequest): Record<string, unknown> {
  const r = asObject(input);
  restrictKeys(r, [
    'profile_resource_id',
    'profile_revision_id',
    'representation',
    'mode',
    'top_k',
    'post_id',
    'query_text',
    'query_post_id',
    'rerank',
  ]);
  const mode = asChoice(r.mode, SEARCH_MODES);
  const out: Record<string, unknown> = {
    profile_resource_id: asInt(r.profile_resource_id, 1),
    profile_revision_id: asInt(r.profile_revision_id, 1),
    representation: asChoice(r.representation, CORE_SEARCH_REPRESENTATIONS),
    mode,
    top_k: asInt(r.top_k, 1, 100),
  };
  const modeField = mode === 'stored_vector' ? 'post_id' : mode === 'text_query' ? 'query_text' : 'query_post_id';
  for (const key of ['post_id', 'query_text', 'query_post_id'] as const) {
    if (key !== modeField && key in r && r[key] !== undefined) invalidResponse();
  }
  if (modeField === 'query_text') {
    const q = asNonEmptyString(r.query_text).trim();
    if (!q || new TextEncoder().encode(q).length > 4096) invalidResponse();
    out.query_text = q;
  } else {
    out[modeField] = asInt(r[modeField], 1);
  }
  if ('rerank' in r && r.rerank !== undefined) {
    const v = asObject(r.rerank);
    restrictKeys(v, ['enabled', 'candidate_limit', 'return_limit', 'failure_policy']);
    const rr: Record<string, unknown> = {};
    if ('enabled' in v && v.enabled !== undefined) rr.enabled = asBool(v.enabled);
    if ('candidate_limit' in v && v.candidate_limit !== undefined) rr.candidate_limit = asInt(v.candidate_limit, 1, 128);
    if ('return_limit' in v && v.return_limit !== undefined) rr.return_limit = asInt(v.return_limit, 1, 100);
    if ('failure_policy' in v && v.failure_policy !== undefined) rr.failure_policy = asChoice(v.failure_policy, RERANK_POLICIES);
    if (
      typeof rr.candidate_limit === 'number' &&
      typeof rr.return_limit === 'number' &&
      rr.return_limit > rr.candidate_limit
    ) {
      invalidResponse();
    }
    out.rerank = rr;
  }
  return out;
}

export function mapCoreSearchResponse(raw: unknown, expected?: CoreSearchRequest): CoreSearchResponse {
  const r = asObject(raw);
  const mode = asChoice(r.search_mode, SEARCH_MODES);
  const representation = asChoice(r.query_representation, CORE_SEARCH_REPRESENTATIONS);
  const profileResourceId = asInt(r.profile_resource_id, 1);
  const profileRevisionId = asInt(r.profile_revision_id, 1);
  if (
    expected &&
    (profileResourceId !== expected.profile_resource_id ||
      profileRevisionId !== expected.profile_revision_id ||
      mode !== expected.mode ||
      representation !== expected.representation)
  ) {
    return invalidResponse();
  }
  const s = asObject(r.stages);
  const stages: CoreSearchStageMetrics = Object.freeze({
    queryEmbeddingStatus: asChoice(s.query_embedding_status, ['not_used', 'succeeded', 'failed']),
    retrievalStatus: asChoice(s.retrieval_status, ['succeeded', 'empty', 'incompatible_space']),
    rerankStatus: asChoice(s.rerank_status, ['disabled', 'applied', 'fallback_after_error', 'failed']),
    candidatesScanned: asInt(s.candidates_scanned, 0),
    candidatesAuthorized: asInt(s.candidates_authorized, 0),
    rerankInputCount: 'rerank_input_count' in s && s.rerank_input_count !== undefined ? asInt(s.rerank_input_count, 0) : null,
    rerankFailureCode: 'rerank_failure_code' in s && s.rerank_failure_code !== undefined ? asNonEmptyString(s.rerank_failure_code) : null,
  });
  if (stages.candidatesAuthorized > stages.candidatesScanned) return invalidResponse();
  const seen = new Set<number>();
  const hits = asArray(r.hits).map((entry, idx) => {
    const h = asObject(entry);
    const postId = asInt(h.post_id, 1);
    if (seen.has(postId)) return invalidResponse();
    seen.add(postId);
    return Object.freeze({
      postId,
      rank: idx + 1,
      retrievalDistance: asFinite(h.retrieval_distance),
      rerankScore: 'rerank_score' in h && h.rerank_score !== null && h.rerank_score !== undefined ? asFinite(h.rerank_score) : null,
      producerProfileResourceId: asInt(h.producer_profile_resource_id, 1),
      producerProfileRevisionId: asInt(h.producer_profile_revision_id, 1),
    });
  });
  if (hits.length > stages.candidatesAuthorized || (expected && hits.length > expected.top_k)) {
    return invalidResponse();
  }
  return Object.freeze({
    profileResourceId,
    profileRevisionId,
    mode,
    representation,
    vectorSpaceCompatible: asBool(r.vector_space_compatible),
    complete: asBool(r.complete),
    stages,
    hits: Object.freeze(hits),
    rerankApplied: stages.rerankStatus === 'applied',
    rerankFallback: stages.rerankStatus === 'fallback_after_error',
  });
}

export function serializeCoreGraphRequest(input: CoreGraphRequest): Record<string, unknown> {
  const r = asObject(input);
  restrictKeys(r, ['profile_resource_id', 'profile_revision_id', 'representation', 'seed_post_id', 'top_k']);
  return {
    profile_resource_id: asInt(r.profile_resource_id, 1),
    profile_revision_id: asInt(r.profile_revision_id, 1),
    representation: asChoice(r.representation, CORE_SEARCH_REPRESENTATIONS),
    seed_post_id: asInt(r.seed_post_id, 1),
    top_k: asInt(r.top_k, 1, 20),
  };
}

export function mapCoreGraphResponse(raw: unknown, expected?: CoreGraphRequest): CoreGraphResponse {
  const r = asObject(raw);
  const profileResourceId = asInt(r.profile_resource_id, 1);
  const profileRevisionId = asInt(r.profile_revision_id, 1);
  const representation = asChoice(r.representation, CORE_SEARCH_REPRESENTATIONS);
  if (
    expected &&
    (profileResourceId !== expected.profile_resource_id ||
      profileRevisionId !== expected.profile_revision_id ||
      representation !== expected.representation)
  ) {
    return invalidResponse();
  }
  const ids = new Set<number>();
  const nodes = asArray(r.nodes).map(entry => {
    const n = asObject(entry);
    const postId = asInt(n.post_id, 1);
    if (ids.has(postId)) return invalidResponse();
    ids.add(postId);
    return Object.freeze({
      postId,
      x: asFinite(n.x),
      y: asFinite(n.y),
      origin: 'origin' in n && n.origin !== undefined ? asBool(n.origin) : false,
    });
  });
  const origins = nodes.filter(n => n.origin);
  if (origins.length !== 1 || (expected && origins[0]!.postId !== expected.seed_post_id)) {
    return invalidResponse();
  }
  const edges = asArray(r.edges).map(entry => {
    const e = asObject(entry);
    const sourcePostId = asInt(e.source_post_id, 1);
    const targetPostId = asInt(e.target_post_id, 1);
    if (!ids.has(sourcePostId) || !ids.has(targetPostId)) return invalidResponse();
    return Object.freeze({
      sourcePostId,
      targetPostId,
      distance: asFinite(e.distance),
    });
  });
  return Object.freeze({
    profileResourceId,
    profileRevisionId,
    representation,
    complete: asBool(r.complete),
    nodes: Object.freeze(nodes),
    edges: Object.freeze(edges),
  });
}

export function serializeOperatorBudgetPutRequest(input: OperatorBudgetPutRequest): Record<string, unknown> {
  const b = asObject(input);
  restrictKeys(b, ['cap_usd', 'daily_cap_usd', 'max_attempts', 'max_logical_attempts', 'max_concurrent_paid', 'reason']);
  const out: Record<string, unknown> = {
    cap_usd: asDecimal(b.cap_usd),
    max_attempts: asInt(b.max_attempts, 1),
    max_logical_attempts: asInt(b.max_logical_attempts, 1),
    max_concurrent_paid: asInt(b.max_concurrent_paid, 1),
  };
  if ('daily_cap_usd' in b && b.daily_cap_usd !== undefined) {
    out.daily_cap_usd = b.daily_cap_usd === null ? null : asDecimal(b.daily_cap_usd);
  }
  if ('reason' in b && b.reason !== undefined) {
    if (typeof b.reason !== 'string' || new TextEncoder().encode(b.reason).length > 256) invalidResponse();
    out.reason = b.reason;
  }
  return out;
}

export function mapOperatorBudgetSummary(raw: unknown, expectedAccount?: string): OperatorBudgetAccount {
  const b = asObject(raw);
  const account = asNonEmptyString(b.account);
  if (expectedAccount !== undefined && account !== expectedAccount) return invalidResponse();
  return Object.freeze({
    account,
    capUsd: asDecimal(b.cap_usd),
    dailyCapUsd: b.daily_cap_usd === undefined || b.daily_cap_usd === null ? null : asDecimal(b.daily_cap_usd),
    dailyUsedUsd: asDecimal(b.daily_used_usd),
    settledUsd: asDecimal(b.settled_usd),
    reservedOpenUsd: asDecimal(b.reserved_open_usd),
    unresolvedUsd: asDecimal(b.unresolved_usd),
    remainingUsd: asDecimal(b.remaining_usd),
    attempts: asInt(b.attempts, 0),
    maxAttempts: asInt(b.max_attempts, 1),
    maxLogicalAttempts: asInt(b.max_logical_attempts, 1),
    maxConcurrentPaid: asInt(b.max_concurrent_paid, 1),
    openReservations: asInt(b.open_reservations, 0),
    unknownReservations: asInt(b.unknown_reservations, 0),
    updatedAt: asNonEmptyString(b.updated_at),
  });
}

export function mapOperatorBudgetDetail(raw: unknown, expectedAccount?: string): OperatorBudgetDetail {
  const d = asObject(raw);
  const summary = mapOperatorBudgetSummary(d.summary, expectedAccount);
  const events = asArray(d.events).map(entry => {
    const e = asObject(entry);
    return Object.freeze({
      id: asInt(e.id, 1),
      kind: asNonEmptyString(e.kind),
      actorSubject: asNonEmptyString(e.actor_subject),
      reason: typeof e.reason === 'string' && e.reason.length > 0 ? e.reason : null,
      createdAt: asNonEmptyString(e.created_at),
    });
  });
  const unresolved = asArray(d.unresolved).map(entry => Object.freeze({ ...asObject(entry) }));
  return Object.freeze({
    summary,
    events: Object.freeze(events),
    unresolved: Object.freeze(unresolved),
  });
}
