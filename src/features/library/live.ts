import type { AssetRef, Page, PostRef } from '../../core/contracts.ts';
import { AppError } from '../../core/errors.ts';
import { apiPath, array, bool, integer, invalidResponse, record, string, unsupported, uuid } from '../../infrastructure/http/client.ts';
import type { HttpClient, WritableJsonClient } from '../../infrastructure/http/client.ts';
import type { ContentRatingSummary, EditOperation, LibraryAPI, MetadataEdit, Post, PostSort, Pool, Tag } from './contract.ts';
import { readContentRating } from './content-rating.ts';

function optionalText(value: unknown): string | null { return value == null ? null : string(value); }
function positive(value: unknown): number { const n = integer(value); if (n < 1) return invalidResponse(); return n; }
function postId(value: string): string {
  if (!/^[1-9][0-9]{0,15}$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw new AppError('validation', '無效的圖片 ID。');
  return value;
}
function pageNumber(cursor?: string): number {
  if (cursor === undefined) return 1;
  if (!/^[1-9][0-9]{0,3}$/.test(cursor) || Number(cursor) > 1000)
    throw new AppError('validation', '無效的 Booru 頁碼。');
  return Number(cursor);
}
function pageOf<T>(items: T[], nextCursor: string | null = null): Page<T> {
  return { items, nextCursor, total: null };
}
export const postSorts: readonly PostSort[] = ['newest','oldest','score','score_asc','mpixels','mpixels_asc','landscape','portrait','change','change_desc','random'];
export function validateNativeTags(tags: string): string {
  if (new TextEncoder().encode(tags).length > 1024 || tags.trim().split(/\s+/).filter(Boolean).length > 32 || /[\u0000-\u001f\u007f]/.test(tags) || /(?:^|\s)[-~]?(?:limit|order|md5):/i.test(tags))
    throw new AppError('validation', '搜尋最多 32 個詞、1024 bytes；請使用排序與分頁控制，不使用 limit:、order: 或 md5:。');
  return tags.trim();
}
export function validateCoreTags(raw: string): string {
  if (/[\u0000-\u001f\u007f]/.test(raw))
    throw new AppError('validation', '請使用空格分隔標籤，不可包含換行或控制字元。');
  const words = raw.trim().split(/\s+/u).filter(Boolean);
  const tags = words.join(' ');
  if (words.length > 6)
    throw new AppError('validation', `Core 最多支援六個標籤（目前 ${words.length} 個），請移除多餘詞彙。`);
  if (tags.length > 256)
    throw new AppError('validation', `搜尋條件超過 256 字元（目前 ${tags.length} 字元），請縮短標籤查詢。`);
  const invalid = words.find(w => !/^[\p{L}\p{M}\p{N}_():-]{1,80}$/u.test(w) || /^[-~]|^(?:limit|order|md5):/i.test(w));
  if (invalid)
    throw new AppError('validation', `標籤「${invalid}」不合法：這個來源不支援排除（-）、萬用字元或特殊語法。`);
  return tags;
}
function editOperations(value: unknown): Readonly<Record<string, EditOperation>> {
  if (value == null) return {};
  const raw = record(value);
  return Object.fromEntries(['edit_tags','edit_source','edit_rating','delete'].flatMap((key) => {
    if (raw[key] == null) return [];
    const op = record(raw[key]); return [[key, { supported: bool(op.supported), reason: optionalText(op.reason), concurrency: optionalText(op.concurrency) }]];
  }));
}
export function metadataPayload(intent: MetadataEdit) {
  if (intent.expectedChange == null || !Number.isSafeInteger(intent.expectedChange) || intent.expectedChange < 0) throw new AppError('validation','缺少有效的圖片修改版本。');
  const tagPattern = /^[a-z0-9_()!?'.][a-z0-9_()!?'.-]{0,99}$/;
  const add = [...new Set(intent.addTags)], remove = [...new Set(intent.removeTags)];
  if (add.length > 64 || remove.length > 64 || [...add,...remove].some(t => !tagPattern.test(t)) || add.some(t => remove.includes(t))) throw new AppError('validation','標籤修改須為普通標籤，每組最多 64 個，且不可同時新增及移除。');
  const rating = intent.rating === 'safe' ? 's' : intent.rating === 'questionable' ? 'q' : intent.rating === 'explicit' ? 'e' : undefined;
  if (intent.source !== undefined && (new TextEncoder().encode(intent.source).length > 1024 || /[\u0000-\u001f\u007f]/.test(intent.source))) throw new AppError('validation','來源須為單行、最多 1024 bytes。');
  if (!add.length && !remove.length && rating === undefined && intent.source === undefined) throw new AppError('validation','沒有修改項目。');
  return {expected_change:intent.expectedChange, ...(add.length ? {add_tags:add} : {}), ...(remove.length ? {remove_tags:remove} : {}), ...(rating === undefined ? {} : {rating}), ...(intent.source === undefined ? {} : {source:intent.source})};
}
export function mapBooruPost(value: unknown): Post {
  const p = record(value);
  const ref: PostRef = { instanceId: string(p.instance_id), postId: String(positive(p.id)) };
  const rating = p.rating === 's' ? 'safe' : p.rating === 'q' ? 'questionable' : p.rating === 'e' ? 'explicit' : 'unknown';
  let asset: AssetRef | null = null;
  let nsfw: ContentRatingSummary | null = null;
  if (p.processing != null) {
    const link = record(p.processing);
    asset = { assetId: uuid(link.asset_id), contentRevision: String(positive(link.revision)), generation: null };
    if (!p.media_restricted && p.status !== 'deleted') nsfw = readContentRating(link.metadata);
  }
  const media = record(p.media ?? {});
  const mediaPath = (variant: 'preview' | 'sample' | 'original'): string | null => {
    const expected = '/v1/booru/posts/' + ref.postId + '/media/' + variant;
    return !p.media_restricted && media[variant] === expected ? apiPath(expected) : null;
  };
  return { ref, asset, tags: array(p.tags).map(string), rating, nsfw,
    source: optionalText(p.source), width: integer(p.width), height: integer(p.height),
    format: optionalText(p.file_ext), createdAt: optionalText(p.created_at), thumbnail: null,
    change: p.change == null ? null : integer(p.change), status: optionalText(p.status), score: p.score == null ? null : integer(p.score),
    tagTypes: p.tag_types == null ? {} : Object.fromEntries(Object.entries(record(p.tag_types)).map(([k,v]) => [k,string(v)])), edits: editOperations(p.edit),
    media: { preview: mediaPath('preview'), sample: mediaPath('sample'), original: mediaPath('original') } };
}
export function createLiveLibraryAPI(http: HttpClient & Partial<Pick<WritableJsonClient, 'patch'>>): LibraryAPI {
  return {
    async listPosts(query, context) {
      if (query.collection) return unsupported();
      const page = pageNumber(query.cursor);
      if (!postSorts.includes(query.sort) || !Number.isSafeInteger(query.limit) || query.limit < 1 || query.limit > 100) throw new AppError('validation','無效的排序或每頁數量。');
      const result = record(await http.get('/v1/booru/posts', { tags: validateNativeTags(query.tags) || undefined, sort: query.sort === 'oldest' ? 'id' : query.sort === 'newest' ? 'id_desc' : query.sort, page, limit: query.limit }, context));
      const instance = string(result.instance_id);
      if (integer(result.page) !== page) return invalidResponse();
      const items = array(result.posts).map(mapBooruPost);
      if (items.some((item) => item.ref.instanceId !== instance)) return invalidResponse();
      return pageOf(items, bool(result.has_more) && page < 1000 ? String(page + 1) : null);
    },
    async getPost(ref, context) {
      const post = mapBooruPost(await http.get('/v1/booru/posts/' + postId(ref.postId), undefined, context));
      if (post.ref.instanceId !== ref.instanceId || post.ref.postId !== ref.postId)
        throw new AppError('not_found', '找不到對應的 Booru 圖片。');
      return post;
    },
    async listTags(query, context) {
      if (query.cursor) return unsupported();
      const prefix = query.search.replace(/^[-~]/, '');
      if (new TextEncoder().encode(prefix).length > 100 || /[\s*?\u0000-\u001f]/.test(prefix)) throw new AppError('validation','標籤前綴不可含空白、萬用字元，最多 100 bytes。');
      const result = record(await http.get('/v1/booru/tags', { q: prefix || undefined, limit: Math.min(query.limit, 50), order: query.order ?? 'count' }, context));
      return pageOf<Tag>(array(result.tags).map((value) => { const tag = record(value); return { name: string(tag.name), kind: string(tag.type), postCount: integer(tag.count) }; }));
    },
    async listPools(query, context) {
      const page = pageNumber(query.cursor);
      const result = record(await http.get('/v1/booru/pools', { page, ...(query.search ? {q:query.search} : {}) }, context));
      const items = array(result.pools).map((value): Pool => { const pool = record(value); return { id: String(positive(pool.id)), name: string(pool.name), postCount: integer(pool.post_count) }; });
      return pageOf(items, items.length === 20 && page < 1000 ? String(page + 1) : null);
    },
    async getPool(id, query, context) {
      const page = pageNumber(query.cursor);
      const raw = record(await http.get('/v1/booru/pools/' + postId(id), {page}, context));
      if (String(positive(raw.id)) !== id || integer(raw.page) !== page) return invalidResponse();
      const items = array(raw.posts).map(mapBooruPost), postCount = integer(raw.post_count);
      return { id, name: string(raw.name), postCount, description: optionalText(raw.description), posts: pageOf(items, items.length === 40 && page < 1000 ? String(page + 1) : null) };
    },
    async listHistory(query, context) {
      const raw = record(await http.get('/v1/uploads', {limit:query.limit, cursor:query.cursor}, context));
      return pageOf(array(raw.receipts).map((value) => {
        const r = record(value); const jobId = uuid(r.job_id);
        return {id:string(r.idempotency_key), action:string(r.state), createdAt:string(r.created_at), post:null, jobId, plan:string(r.plan_version)};
      }), optionalText(raw.next_cursor));
    },
    async updateMetadata(ref, intent, context) {
      if (!http.patch) return unsupported();
      const payload = metadataPayload(intent);
      // Read the caller's post and capabilities, not a browser assertion of permission.
      const before = await this.getPost(ref, context);
      if (before.change !== intent.expectedChange) throw new AppError('conflict','圖片已變更，請重新讀取後編輯。');
      const needed = [...(intent.addTags.length || intent.removeTags.length ? ['edit_tags'] : []), ...(intent.source !== undefined ? ['edit_source'] : []), ...(intent.rating !== undefined ? ['edit_rating'] : [])];
      if (needed.some(op => before.edits?.[op]?.supported !== true)) throw new AppError('forbidden','後端未開放其中一項編輯。');
      try {
        const updated = mapBooruPost(await http.patch('/v1/booru/posts/' + postId(ref.postId), payload, context));
        if (updated.ref.instanceId !== ref.instanceId || updated.ref.postId !== ref.postId) throw new AppError('acceptance_unknown','操作結果未知，請重新讀取。');
        return {kind:'confirmed', value:updated};
      } catch(e) {
        if (e instanceof AppError && (e.code === 'acceptance_unknown' || e.code === 'unavailable' || e.backendCode === 'outcome_uncertain')) return {kind:'ambiguous', intentId:ref.postId, reconciliationRequired:true};
        throw e;
      }
    },
    async setFavorite() { return unsupported(); },
  };
}
