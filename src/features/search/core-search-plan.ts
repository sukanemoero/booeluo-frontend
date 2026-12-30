import {
  CORE_SEARCH_REPRESENTATIONS,
  type CoreResource, type CoreRevisionDetail, type CoreSearchMode, type CoreSearchRequest,
  type CoreSearchRepresentation, type PersonalProfileSelection,
} from '../core-registry/index.ts';

function positive(value: unknown, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= max;
}
function options(value: unknown): Record<string, unknown> | null {
  if (value === undefined) return {};
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function isActiveSearchProfile(row: CoreResource): row is CoreResource & { activeRevisionId: number } {
  return row.kind === 'profile' && !row.paused && row.state === 'active' && row.workflowContract === 'search' &&
    positive(row.id) && positive(row.activeRevisionId);
}

export function pinnedSearchProfile(rows: readonly CoreResource[], pin: PersonalProfileSelection | null) {
  return pin ? rows.find(row => isActiveSearchProfile(row) &&
    row.id === pin.resourceId && row.activeRevisionId === pin.revisionId) : undefined;
}

export type SearchPlan = Readonly<{
  resource: number;
  revision: number;
  representation: CoreSearchRepresentation;
  text: boolean;
  image: boolean;
  topK: number;
  rerank: 'disabled' | 'optional' | 'required';
  candidates: number;
  returns: number;
}>;

// Read only public revision fields. The backend remains authoritative for active revision,
// effective bindings, media permissions, paid capacity and vector compatibility.
export function searchPlan(row: CoreResource, rev: CoreRevisionDetail, limit: number): SearchPlan | null {
  if (!isActiveSearchProfile(row) || rev.resourceId !== row.id || rev.id !== row.activeRevisionId ||
      rev.kind !== 'profile' || rev.settings.workflow_contract !== 'search') return null;
  const config = options(rev.settings.search_config);
  const rank = options(config?.rerank);
  if (!config || !rank) return null;
  const roles = new Set(rev.bindings.map(b => b.role));
  const target = config.target_representation;
  const representation = CORE_SEARCH_REPRESENTATIONS.find(r =>
    (target === undefined || target === r) && (roles.has(r) || roles.has('query_embedding')));
  const modalities = config.query_modalities;
  if (!representation || (modalities !== undefined && (!Array.isArray(modalities) ||
      modalities.some(m => m !== 'text' && m !== 'image')))) return null;
  // Match Backend defaults, including the required failure policy if rerank is enabled.
  const topK = config.default_top_k === undefined ? Math.min(100, Math.max(1, limit)) : config.default_top_k;
  const candidates = rank.candidate_limit === undefined ? 50 : rank.candidate_limit;
  const returns = rank.return_limit === undefined ? 20 : rank.return_limit;
  const policy = rank.failure_policy === undefined ? 'required' : rank.failure_policy;
  if (!positive(topK, 100) || !positive(candidates, 128) || !positive(returns, 100) ||
      (rank.enabled !== undefined && typeof rank.enabled !== 'boolean') ||
      (policy !== 'optional' && policy !== 'required') ||
      (rank.candidate_limit !== undefined && rank.return_limit !== undefined && returns > candidates) ||
      (rank.enabled === true && !roles.has('rerank'))) return null;
  return {
    resource: row.id, revision: rev.id, representation, topK,
    image: modalities === undefined || modalities.includes('image'),
    text: modalities === undefined || modalities.includes('text'),
    rerank: rank.enabled === true ? policy : 'disabled', candidates, returns: Math.min(candidates, returns),
  };
}

export type SearchDraft = Readonly<{
  mode: CoreSearchMode;
  query: string;
  post: string;
  topK: string;
  rerank: boolean;
  candidates: string;
  returns: string;
  policy: 'required' | 'optional';
  imageApproved: boolean;
  textApproved: boolean;
  rerankApproved: boolean;
}>;

export function initialSearchDraft(plan: SearchPlan): SearchDraft {
  return {
    mode: plan.text ? 'text_query' : 'stored_vector', query: '', post: '', topK: String(plan.topK),
    rerank: plan.rerank !== 'disabled', policy: plan.rerank === 'required' ? 'required' : 'optional',
    candidates: String(plan.candidates), returns: String(Math.min(plan.returns, plan.topK)),
    textApproved: false, imageApproved: false, rerankApproved: false,
  };
}

export function editSearchDraft(draft: SearchDraft, change: Partial<Omit<SearchDraft, 'textApproved' | 'imageApproved' | 'rerankApproved'>>): SearchDraft {
  return { ...draft, ...change, textApproved: false, imageApproved: false, rerankApproved: false };
}

function count(input: string, max: number) {
  return /^[1-9][0-9]{0,15}$/.test(input) && positive(Number(input), max) ? Number(input) : null;
}

export function searchRequest(plan: SearchPlan, draft: SearchDraft): CoreSearchRequest | string {
  const topK = count(draft.topK, 100);
  if (!topK) return 'Top K 請輸入 1 到 100 的整數。';
  if ((!draft.rerank && plan.rerank === 'required') || (draft.rerank && plan.rerank === 'disabled') ||
      (plan.rerank === 'required' && draft.policy !== 'required')) return '重排設定與目前的 Profile 不符。';
  const base = { profile_resource_id: plan.resource, profile_revision_id: plan.revision,
    representation: plan.representation, top_k: topK };
  let rerank: NonNullable<CoreSearchRequest['rerank']> = { enabled: false };
  if (draft.rerank) {
    const candidates = count(draft.candidates, plan.candidates);
    const returns = candidates && count(draft.returns, Math.min(candidates, topK, plan.returns));
    if (!candidates || !returns) return '請檢查重排上限，回傳筆數不得超過候選數、Top K 或 Profile 上限。';
    if (draft.rerankApproved !== true) return '請先確認本次重排可傳送的資料。';
    rerank = { enabled: true, candidate_limit: candidates, return_limit: returns, failure_policy: draft.policy };
  }
  if (draft.mode === 'text_query') {
    const query = draft.query.trim();
    if (!plan.text) return '目前的 Profile 未開放文字查詢。';
    if (!query || new TextEncoder().encode(query).length > 4096) return '請輸入查詢文字，限 4096 個 UTF-8 位元組。';
    if (draft.textApproved !== true) return '請先確認本次查詢文字可傳送給模型服務。';
    return { ...base, rerank, mode: 'text_query', query_text: query };
  }
  const post = count(draft.post.trim(), Number.MAX_SAFE_INTEGER);
  if (draft.mode === 'image_query' && post) {
    if (!plan.image || draft.imageApproved !== true) return '請選擇支援圖片的 Profile 並確認本次圖片外傳。';
    return { ...base, rerank, mode: 'image_query', query_post_id: post };
  }
  if (draft.mode !== 'stored_vector' || !post) return '請輸入有效的 Core Post ID。';
  return { ...base, rerank, mode: 'stored_vector', post_id: post };
}
