import type { AssetRef, Page, PostRef } from '../../core/contracts.ts';
import { AppError } from '../../core/errors.ts';
import { array, bool, integer, invalidResponse, record, string, unsupported, uuid } from '../../infrastructure/http/client.ts';
import type { HttpClient } from '../../infrastructure/http/client.ts';
import type { LibraryAPI, Post, Pool, Tag } from './contract.ts';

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
export function mapBooruPost(value: unknown): Post {
  const p = record(value);
  const ref: PostRef = { instanceId: string(p.instance_id), postId: String(positive(p.id)) };
  const rating = p.rating === 's' ? 'safe' : p.rating === 'q' ? 'questionable' : p.rating === 'e' ? 'explicit' : 'unknown';
  let asset: AssetRef | null = null;
  if (p.processing != null) {
    const link = record(p.processing);
    asset = { assetId: uuid(link.asset_id), contentRevision: String(positive(link.revision)), generation: null };
  }
  const media = record(p.media ?? {});
  const mediaPath = (variant: 'preview' | 'sample' | 'original'): string | null => {
    const expected = '/v1/booru/posts/' + ref.postId + '/media/' + variant;
    return !p.media_restricted && media[variant] === expected ? expected : null;
  };
  return { ref, asset, tags: array(p.tags).map(string), rating,
    source: optionalText(p.source), width: integer(p.width), height: integer(p.height),
    format: optionalText(p.file_ext), createdAt: optionalText(p.created_at), thumbnail: null,
    media: { preview: mediaPath('preview'), sample: mediaPath('sample'), original: mediaPath('original') } };
}
export function createLiveLibraryAPI(http: HttpClient): LibraryAPI {
  return {
    async listPosts(query, context) {
      if (query.collection) return unsupported();
      const page = pageNumber(query.cursor);
      const result = record(await http.get('/v1/booru/posts', { tags: query.tags || undefined, sort: query.sort === 'oldest' ? 'id' : 'id_desc', page, limit: query.limit }, context));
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
      const result = record(await http.get('/v1/booru/tags', { q: query.search || undefined, limit: Math.min(query.limit, 50), order: 'count' }, context));
      return pageOf<Tag>(array(result.tags).map((value) => { const tag = record(value); return { name: string(tag.name), kind: string(tag.type), postCount: integer(tag.count) }; }));
    },
    async listPools(query, context) {
      const page = pageNumber(query.cursor);
      const result = record(await http.get('/v1/booru/pools', { page }, context));
      const items = array(result.pools).map((value): Pool => { const pool = record(value); return { id: String(positive(pool.id)), name: string(pool.name), postCount: integer(pool.post_count) }; });
      return pageOf(items, items.length === 20 && page < 1000 ? String(page + 1) : null);
    },
    async listHistory() { return unsupported(); },
    async updateMetadata() { return unsupported(); },
    async setFavorite() { return unsupported(); },
  };
}
