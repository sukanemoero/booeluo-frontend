import type { ReadAssetViewer } from '../image-viewer/index.ts';
import type { Page, PostRef } from '../../core/contracts.ts';
import { AppError } from '../../core/errors.ts';
import { apiPath, array, integer, invalidResponse, record, string, uuid } from '../../infrastructure/http/client.ts';
import { mapSnapshot } from '../analysis/index.ts';
import type { JsonClient, WritableJsonClient } from '../../infrastructure/http/client.ts';
import type { LibraryAPI, NativeMediaLink, NativeSimilarityRequest, NativeSimilarityResult, Post, Tag } from './contract.ts';
import { createCoreLibraryExtensionsAPI } from './extensions.ts';
import { validateCoreTags } from './live.ts';

function mapCorePost(value: unknown): Post {
  const p = record(value);
  const id = String(integer(p.id));
  const rating = p.rating === 's' ? 'safe' : p.rating === 'q' ? 'questionable' : p.rating === 'e' ? 'explicit' : 'unknown';
  const rawTagTypes = p.tag_types && typeof p.tag_types === 'object' && !Array.isArray(p.tag_types)
    ? Object.fromEntries(Object.entries(p.tag_types as Record<string, unknown>).filter(([, v]) => typeof v === 'string') as [string, string][])
    : {};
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
    tagDigest: typeof p.tag_digest === 'string' ? p.tag_digest : null,
    status: typeof p.status === 'string' ? p.status : null,
    score: typeof p.score === 'number' ? p.score : null,
    isFavorite: typeof p.is_favorite === 'boolean' ? p.is_favorite : null,
    tagTypes: rawTagTypes,
    edits: { edit_tags: { supported: true, reason: null, concurrency: 'additive' } },
    media: {
      preview: apiPath(`/core/v1/posts/${id}/preview`),
      // Never point sample at original so thumbnail fallback cannot trigger original downloads (A10).
      sample: null,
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
      source.schema_version !== 1 || source.media_revision !== 1 || typeof r.analysis_ready !== 'boolean' ||
      (state==='unlinked' && r.analysis_ready) ||
      !/^[0-9a-f]{64}$/.test(string(source.sha256)) || integer(source.file_size)<1 ||
      integer(source.file_size)>16777216 || !['image/jpeg','image/png','image/webp','image/gif'].includes(string(source.content_type)))
    return invalidResponse();
  const ingestionId=uuid(source.ingestion_id);
  const assetId=state==='linked'?uuid(r.asset_id):null;
  const assetRevision=state==='linked'?integer(r.asset_revision):null;
  const generation=state==='linked'?integer(r.generation):null;
  if (state==='linked' && (assetRevision!==1 || generation===null || generation<1) ||
      state==='unlinked' && (r.asset_id!==undefined || r.asset_revision!==undefined || r.generation!==undefined)) return invalidResponse();
  if(r.transfer_approved!==undefined && typeof r.transfer_approved!=='boolean')return invalidResponse();
  if(state==='unlinked' && (r.transfer_approved!==undefined||r.snapshot!==undefined))return invalidResponse();
  const snapshot=r.snapshot==null?null:assetId!==null&&assetRevision!==null?mapSnapshot(r.snapshot,assetId,assetRevision):invalidResponse();
  return {state,assetId,assetRevision,generation,postId,ingestionId,sha256:string(source.sha256),
    analysisReady:r.analysis_ready,transferApproved:typeof r.transfer_approved==='boolean'?r.transfer_approved:null,snapshot};
}

function mapNativeSimilar(raw:unknown,ref:PostRef,req:NativeSimilarityRequest):NativeSimilarityResult {
  const r=record(raw),seen=new Set<string>([ref.postId]);
  if(String(integer(r.origin_post_id))!==ref.postId||integer(r.core_resource_id)!==req.resourceId||
      integer(r.core_revision_id)!==req.revisionId||r.role!==req.role||typeof r.complete!=='boolean')return invalidResponse();
  const hits=array(r.hits).map(value=>{
    const h=record(value),postId=String(integer(h.post_id)),distance=h.distance;
    if(!/^[1-9][0-9]*$/.test(postId)||seen.has(postId)||typeof distance!=='number'||!Number.isFinite(distance)||distance< -1e-6||distance>2+1e-6)return invalidResponse();
    seen.add(postId);return {postId,distance};
  });
  if(hits.length>req.topK||hits.some((h,i)=>i>0&&h.distance<(hits[i-1]?.distance??h.distance)))return invalidResponse();
  return {originPostId:ref.postId,resourceId:req.resourceId,revisionId:req.revisionId,role:req.role,complete:r.complete,hits};
}

/** Integrated Core Library adapter targeting /core/v1/{posts,tags,ingestions}. */
export function createCoreLibraryAPI(http: JsonClient & Partial<Pick<WritableJsonClient,'delete'>>): LibraryAPI {
  return {
    corePosts: true,
    async nativeSimilar(ref,req,context){
      const path=nativeLinkPath(ref).replace(/asset-link$/,'similar');
      if(!Number.isSafeInteger(req.resourceId)||req.resourceId<1||!Number.isSafeInteger(req.revisionId)||req.revisionId<1||
        !['semantic','affective','embedding'].includes(req.role)||!Number.isSafeInteger(req.topK)||req.topK<1||req.topK>20)
        throw new AppError('validation','無效的 Profile 或搜尋設定。');
      return mapNativeSimilar(await http.post(path,{core_resource_id:req.resourceId,core_revision_id:req.revisionId,role:req.role,top_k:req.topK},context),ref,req);
    },
    async getNativeMediaLink(ref, context) {
      return mapNativeLink(await http.get(nativeLinkPath(ref), undefined, context), ref);
    },
    async linkNativeMedia(ref, context) {
      const result=mapNativeLink(await http.post(nativeLinkPath(ref), undefined, context), ref);
      if (result.state!=='linked') return invalidResponse();
      return result;
    },
    async setNativeTransferApproval(ref,expected,active,context){
      if(expected.state!=='linked'||!expected.assetId||expected.transferApproved===null||expected.transferApproved===active)
        throw new AppError('validation','請確認原生圖片的外傳核准變更。');
      const current=mapNativeLink(await http.get(nativeLinkPath(ref),undefined,context),ref);
      if(current.state!=='linked'||current.assetId!==expected.assetId||current.assetRevision!==expected.assetRevision||
        current.generation!==expected.generation||current.sha256!==expected.sha256||current.transferApproved!==expected.transferApproved||
        (active&&!current.analysisReady))throw new AppError('conflict','原圖或授權狀態已變更，請重新確認。');
      const path='/v1/assets/'+uuid(current.assetId)+'/transfer-approval';
      if(!active&&!http.delete)throw new AppError('unsupported','目前沒有撤銷授權的 Adapter。');
      const out=record(active?await http.post(path,{note:'Core native media: explicit owner consent'},context):await http.delete!(path,context));
      if(uuid(out.asset_id)!==current.assetId||out.scope!=='external_model'||out.active!==active)return invalidResponse();
    },
    async listPosts(query, context) {
      if (query.sort !== 'newest' && query.sort !== 'oldest') {
        throw new AppError('unsupported', 'Core 目前僅支援依圖片編號排序。');
      }
      const normalizedTags = validateCoreTags(query.tags);
      if(query.match || query.exclude || query.minWidth || query.minHeight){
        const terms = validateCoreTags([normalizedTags,query.exclude].filter(Boolean).join(' '));
        if(terms.includes(':'))throw new AppError('validation','進階比對的標籤不可包含冒號。');
      }
      const raw = record(await http.get('/core/v1/posts', {
        ...(query.sort === 'oldest' ? { sort: 'oldest' } : {}),
        ...(query.collection ? { collection: query.collection } : {}),
        ...(query.rating ? { rating: query.rating } : {}),
        ...(query.match ? { match: query.match } : {}),
        ...(query.exclude ? { exclude: query.exclude } : {}),
        ...(query.minWidth ? { min_width: query.minWidth } : {}),
        ...(query.minHeight ? { min_height: query.minHeight } : {}),
        tags: normalizedTags || undefined,
        limit: Math.min(Math.max(query.limit, 1), 100),
        ...(query.cursor ? { after: query.cursor } : {}),
      }, context));
      // Older Core versions silently ignored these filters. Never show all posts as favorites.
      if (((query.match || query.exclude || query.minHeight || query.minWidth) && raw.filters_applied !== true) ||
          (query.collection && raw.collection !== query.collection) ||
          (query.sort === 'oldest' && raw.sort !== query.sort)) {
        throw new AppError('unsupported', '目前 Core 版本未確認已套用此篩選或排序。');
      }
      const items = array(raw.items).map(mapCorePost);
      return { items, nextCursor: raw.next == null ? null : string(raw.next), total: null };
    },
    async getPost(ref, context) {
      if (ref.instanceId !== 'core' || !/^[1-9][0-9]*$/.test(ref.postId)) return invalidResponse();
      const post = mapCorePost(await http.get('/core/v1/posts/' + ref.postId, undefined, context));
      if (post.ref.postId !== ref.postId || post.status === 'deleted') return invalidResponse();
      return post;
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
          aliases: array(t.aliases ?? []).map(string),
          postCount: integer(t.post_count),
        };
      });
      return { items, nextCursor: null, total: null };
    },
    async listPools() {
      throw new AppError('unsupported', '這個圖庫尚未提供圖集功能。');
    },
    async getPool() {
      throw new AppError('unsupported', 'Core 原生 API 尚未提供 Pools 查詢。');
    },
    async listHistory(query, context) {
      const limit = Math.min(Math.max(query.limit, 1), 50);
      const params = query.cursor || limit !== 50 ? { limit, ...(query.cursor ? { before: query.cursor } : {}) } : undefined;
      const raw = record(await http.get('/core/v1/ingestions', params, context));
      const nextCursor = raw.next == null ? null : string(raw.next);
      if (nextCursor && (nextCursor === query.cursor || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(nextCursor))) {
        throw new AppError('unavailable', '收據分頁資料無效，請重新整理。');
      }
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
      return { items, nextCursor, total: null };
    },
    async updateMetadata(ref, intent, context) {
      const uniqueAdd = [...new Set(intent.addTags.map(t => t.trim()).filter(Boolean))];
      if (uniqueAdd.length === 0) {
        return { kind: 'confirmed', value: await this.getPost(ref, context) };
      }
      if (uniqueAdd.length > 64) {
        throw new AppError('validation', '每次最多新增 64 個標籤。');
      }
      const idemKey = intent.idempotencyKey && intent.idempotencyKey.trim().length > 0
        ? intent.idempotencyKey.trim()
        : `ui-${ref.postId}-${uniqueAdd.slice().sort().join(',')}`;
      const body: Record<string, unknown> = {
        idempotency_key: idemKey,
        add_tags: uniqueAdd,
      };
      if (intent.expectedTagDigest) {
        body.expected_tag_digest = intent.expectedTagDigest;
      }
      const raw = await http.post(`/core/v1/posts/${ref.postId}/tags/additive`, body, context);
      const res = record(raw);
      if (!Array.isArray(res.tags)) return invalidResponse();
      return { kind: 'confirmed', value: await this.getPost(ref, context) };
    },
    async setFavorite(ref, intent, context) {
      const id = Number(ref.postId);
      if(ref.instanceId!=='core'||!Number.isSafeInteger(id)||id<1||String(id)!==ref.postId)return invalidResponse();
      const result=await createCoreLibraryExtensionsAPI(http).setFavorite(id,intent.favorite,context);
      if(result.postId!==id||result.isFavorite!==intent.favorite)return invalidResponse();
      return {kind:'confirmed',value:{favorite:result.isFavorite}};
    },
  };
}

/** Use the authorized native Post projection, never an asset lookup by numeric ID. */
export function createCoreUploadViewer(library: LibraryAPI): ReadAssetViewer {
  return async (id, _revision, key, signal) => {
    const post = await library.getPost({ instanceId: 'core', postId: id }, { signal });
    if (post.ref.instanceId !== 'core' || post.ref.postId !== id || post.status === 'deleted') return invalidResponse();
    return {
      key, title: '#' + id, preview: post.media?.preview ?? null, sample: null,
      rating: post.nsfw ?? null, nativeRating: post.rating, post: post.ref, asset: null, details: [], tags: post.tags, caption: null,
    };
  };
}
