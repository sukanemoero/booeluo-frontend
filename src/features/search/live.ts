import type { RequestContext } from '../../core/contracts.ts';
import { AppError } from '../../core/errors.ts';
import type { JsonClient } from '../../infrastructure/http/client.ts';
import { array, integer, invalidResponse, record, string, uuid } from '../../infrastructure/http/client.ts';
export type TextSpace = Readonly<{ id: string; dimension: number; metric: string; profiles: readonly string[] }>;
export type TextResult = Readonly<{ assetId: string; revision: number; distance: number | null; metric: string | null }>;
export type TextResultSet = Readonly<{ id: string; items: readonly TextResult[]; hidden: number }>;
export interface LiveTextSearch {
  listSpaces(context?: RequestContext): Promise<readonly TextSpace[]>;
  search(spaceId: string, profileId: string, text: string, limit: number, approved: boolean, context?: RequestContext): Promise<TextResultSet>;
  getSet(id: string, context?: RequestContext): Promise<TextResultSet>;
}
export function mapTextSpaces(raw: unknown): readonly TextSpace[] {
  return array(record(raw).spaces).map((v) => {
    const s = record(v);
    const metric = string(s.metric);
    if (!['cosine','l2','inner_product'].includes(metric)) return invalidResponse();
    const profiles = array(s.members).map(record).filter((m) => ['query','both'].includes(string(m.role)) && array(m.input_scopes).map(string).includes('text')).map((m) => string(m.profile_id));
    return { id: string(s.id), dimension: integer(s.dimension), metric, profiles };
  }).filter((s) => s.profiles.length > 0);
}
export function mapTextSet(raw: unknown): TextResultSet {
  const s = record(raw);
  const candidates = array(s.candidates ?? []).map((rawCandidate) => {
    const c = record(rawCandidate);
    const component = array(c.components ?? []).map(record).find((v) => v.origin === 'text') ?? array(c.components ?? []).map(record)[0];
    return { key: uuid(c.candidate_id), ordinal: integer(c.ordinal), assetId: uuid(c.asset_id), revision: integer(c.revision), distance: typeof component?.distance === 'number' && Number.isFinite(component.distance) ? component.distance : null, metric: typeof component?.metric === 'string' ? component.metric : null };
  });
  const ranking = array(s.ranking ?? []).map(uuid);
  const rank = new Map(ranking.map((key, index) => [key, index]));
  candidates.sort((a,b) => (rank.get(a.key) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.key) ?? Number.MAX_SAFE_INTEGER) || a.ordinal - b.ordinal);
  return { id: uuid(s.id), items: candidates.map(({ assetId, revision, distance, metric }) => ({ assetId, revision, distance, metric })), hidden: integer(s.hidden_candidates ?? 0) };
}
export function createLiveTextSearch(http: JsonClient): LiveTextSearch {
  return {
    listSpaces: async (ctx) => mapTextSpaces(await http.get('/v1/search/spaces', undefined, ctx)),
    async search(spaceId, profileId, text, limit, approved, ctx) {
      if (!approved || !text.trim() || text.length > 1000 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new AppError('validation', '請確認查詢文字、外傳授權及搜尋數量。');
      const spaces = await this.listSpaces(ctx);
      if (!spaces.some((s) => s.id === spaceId && s.profiles.includes(profileId))) throw new AppError('validation', '向量空間或查詢 Profile 已變更，請重新選擇。');
      return mapTextSet(record(await http.post('/v1/search/text', { space_id: spaceId, query_profile_id: profileId, text: text.trim(), top_k: limit }, ctx)).candidate_set);
    },
    async getSet(id, ctx) { const result = mapTextSet(await http.get(`/v1/search/sets/${uuid(id)}`, undefined, ctx)); if (result.id !== id) return invalidResponse(); return result; },
  };
}
