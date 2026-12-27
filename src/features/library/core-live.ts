import type { Page, PostRef } from '../../core/contracts.ts';
import { AppError } from '../../core/errors.ts';
import { apiPath, array, integer, invalidResponse, record, string, uuid } from '../../infrastructure/http/client.ts';
import type { JsonClient } from '../../infrastructure/http/client.ts';
import type { LibraryAPI, NativeMediaLink, Post, Tag } from './contract.ts';

function mapCorePost(value: unknown): Post {
  const p = record(value);
  const id = String(integer(p.id));
  const rating = p.rating === 's' ? 'safe' : p.rating === 'q' ? 'questionable' : p.rating === 'e' ? 'explicit' : 'unknown';
  return {
    ref: { instanceId: 'core', postId: id },
    asset: null,
    tags: array(p.tags).map(string),
    rating,
    nsfw: null,
    source: null,
    width: integer(p.width),
    height: integer(p.height),
    format: typeof p.file_ext === 'string' ? p.file_ext : null,
    createdAt: typeof p.created_at === 'string' ? p.created_at : null,
    thumbnail: null,
    change: null,
    status: typeof p.status === 'string' ? p.status : null,
    score: typeof p.score === 'number' ? p.score : null,
    tagTypes: {},
    edits: { edit_tags: { supported: true, reason: null, concurrency: 'additive' } },
    media: {
      preview: apiPath(`/core/v1/posts/${id}/preview`),
      sample: apiPath(`/core/v1/posts/${id}/original`),
      original: apiPath(`/core/v1/posts/${id}/original`),
    },
  };
}

function nativeLinkPath(ref: PostRef): string {
  if (ref.instanceId !== 'core' || !/^[1-9][0-9]{0,15}$/.test(ref.postId) || !Number.isSafeInteger(Number(ref.postId)))
    throw new AppError('validation', '無效的 Core Post ID。');
  return '/v1/core/posts/' + ref.postId + '/asset-link';
}
function mapNativeLink(raw: unknown, ref: PostRef): NativeMediaLink {
  const r = record(raw), source = record(r.source);
  const state = r.state;
  const postId = String(integer(source.post_id));
  if ((state !== 'linked' && state !== 'unlinked') || postId !== ref.postId ||
      source.schema_version !== 1 || source.media_revision !== 1 || r.analysis_ready !== false ||
      !/^[0-9a-f]{64}$/.test(string(source.sha256)) || integer(source.file_size)<1 ||
      integer(source.file_size)>16777216 || !['image/jpeg','image/png','image/webp','image/gif'].includes(string(source.content_type)))
    return invalidResponse();
  const ingestionId=uuid(source.ingestion_id);
  const assetId=state==='linked'?uuid(r.asset_id):null;
  const assetRevision=state==='linked'?integer(r.asset_revision):null;
  const generation=state==='linked'?integer(r.generation):null;
  if (state==='linked' && (assetRevision!==1 || generation===null || generation<1) ||
      state==='unlinked' && (r.asset_id!==undefined || r.asset_revision!==undefined || r.generation!==undefined)) return invalidResponse();
  return {state,assetId,assetRevision,generation,postId,ingestionId,sha256:string(source.sha256),analysisReady:false};
}

/** Integrated Core Library adapter targeting /core/v1/{posts,tags,ingestions}. */
export function createCoreLibraryAPI(http: JsonClient): LibraryAPI {
  return {
    async getNativeMediaLink(ref, context) {
      return mapNativeLink(await http.get(nativeLinkPath(ref), undefined, context), ref);
    },
    async linkNativeMedia(ref, context) {
      const result=mapNativeLink(await http.post(nativeLinkPath(ref), undefined, context), ref);
      if (result.state!=='linked') return invalidResponse();
      return result;
    },
    async listPosts(query, context) {
      const raw = record(await http.get('/core/v1/posts', {
        tags: query.tags.trim() || undefined,
        limit: Math.min(Math.max(query.limit, 1), 100),
        after: query.cursor,
      }, context));
      const items = array(raw.items).map(mapCorePost);
      return { items, nextCursor: raw.next == null ? null : string(raw.next), total: null };
    },
    async getPost(ref, context) {
      return mapCorePost(await http.get(`/core/v1/posts/${ref.postId}`, undefined, context));
    },
    async listTags(query, context): Promise<Page<Tag>> {
      const raw = record(await http.get('/core/v1/tags', {
        q: query.search.trim() || undefined,
        limit: Math.min(Math.max(query.limit, 1), 200),
      }, context));
      const items = array(raw.items).map(entry => {
        const t = record(entry);
        return {
          name: string(t.name),
          kind: String(t.tag_type ?? 'general'),
          postCount: integer(t.post_count),
        };
      });
      return { items, nextCursor: null, total: null };
    },
    async listPools() {
      return { items: [], nextCursor: null, total: null };
    },
    async getPool() {
      throw new AppError('unsupported', 'Core 原生 API 尚未提供 Pools 查詢。');
    },
    async listHistory(_query, context) {
      const raw = record(await http.get('/core/v1/ingestions', undefined, context));
      const items = array(raw.items).map(entry => {
        const op = record(entry);
        const postId = op.post_id == null ? null : String(integer(op.post_id));
        return {
          id: string(op.ingestion_id),
          action: string(op.status),
          createdAt: typeof op.created_at === 'string' ? op.created_at : '',
          post: postId ? { instanceId: 'core', postId } : null,
          plan: 'core-direct-ingestion',
        };
      });
      return { items, nextCursor: null, total: null };
    },
    async updateMetadata(ref, intent, context) {
      if (intent.addTags.length === 0) {
        return { kind: 'confirmed', value: await this.getPost(ref, context) };
      }
      const idemKey = `ui-${ref.postId}-${Date.now()}`;
      const raw = await http.post(`/core/v1/posts/${ref.postId}/tags/additive`, {
        idempotency_key: idemKey,
        add_tags: intent.addTags,
      }, context);
      const res = record(raw);
      if (!Array.isArray(res.tags)) return invalidResponse();
      return { kind: 'confirmed', value: await this.getPost(ref, context) };
    },
    async setFavorite() {
      throw new AppError('unsupported', '目前版本尚未支援收藏寫入。');
    },
  };
}
