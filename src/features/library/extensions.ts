import type { RequestContext } from '../../core/contracts.ts';
import { AppError } from '../../core/errors.ts';
import { array, bool, integer, invalidResponse, record, string, uuid, type JsonClient, type WritableJsonClient } from '../../infrastructure/http/client.ts';

/** Typed adapters for synchronized v1 Core/Backend UX extensions (C01, C03-C07, C08, C10).
 * Every caller must gate usage behind ux_features flags from capabilities. */

export type FavoriteResult = Readonly<{ postId: number; isFavorite: boolean }>;

export type ManagedPool = Readonly<{
  id: number;
  name: string;
  generation: number;
  coverPostId: number | null;
  postIds: readonly number[];
  postCount: number;
}>;

export type SmartCollectionFilters = Readonly<{
  tags?: string;
  collection?: 'all'|'favorites';
  match?: 'exact' | 'contains';
  exclude?: string;
  rating?: 's' | 'q' | 'e';
  sort?: 'newest' | 'oldest';
  min_width?: number;
  min_height?: number;
}>;

export type SmartCollection = Readonly<{
  id: number;
  name: string;
  generation: number;
  filters: SmartCollectionFilters;
}>;

export type TrashEntry = Readonly<{
  postId: number;
  generation: number;
  deletedAt: string;
  restorable: boolean;
  expiresAt: string | null;
}>;

export type TrashRestoreResult = Readonly<{
  postId: number;
  restored: boolean;
  analysisState: string;
}>;

export type DuplicateMember = Readonly<{ assetId: string; revision: number }>;
export type DuplicateGroup = Readonly<{
  id: string;
  version: string;
  reason: 'exact' | 'similar';
  members: readonly DuplicateMember[];
}>;
export type DuplicateResolution = 'keep_all' | 'versions' | 'dismiss';

export type JobAttentionItem = Readonly<{
  assetId: string;
  revision: number;
  postId: number | null;
  jobCount: number;
  reasons: readonly string[];
}>;

export type CharacterSummary = Readonly<{
  id: string;
  name: string;
  aliases: readonly string[];
  works: readonly string[];
  coverAssetId: string | null;
  coverRevision: number | null;
}>;

export type CharacterDetail = CharacterSummary & Readonly<{
  related: readonly CharacterSummary[];
  images: Readonly<{ items: readonly DuplicateMember[]; next: string | null }>;
}>;

function mapPool(raw: unknown): ManagedPool {
  const r = record(raw);
  const postIds = Array.isArray(r.post_ids) ? r.post_ids.map(integer) : [];
  return Object.freeze({
    id: integer(r.id),
    name: string(r.name),
    generation: integer(r.generation),
    coverPostId: r.cover_post_id == null ? null : integer(r.cover_post_id),
    postIds: Object.freeze(postIds),
    postCount: r.post_count == null ? postIds.length : integer(r.post_count),
  });
}

function mapSmartCollection(raw: unknown): SmartCollection {
  const r = record(raw);
  const f = record(r.filters ?? {});
  return Object.freeze({
    id: integer(r.id),
    name: string(r.name),
    generation: integer(r.generation),
    filters: Object.freeze({
      ...(f.collection==='favorites'||f.collection==='all'?{collection:f.collection}:{}),
      ...(typeof f.tags === 'string' ? { tags: f.tags } : {}),
      ...(f.match === 'exact' || f.match === 'contains' ? { match: f.match } : {}),
      ...(typeof f.exclude === 'string' ? { exclude: f.exclude } : {}),
      ...(f.rating === 's' || f.rating === 'q' || f.rating === 'e' ? { rating: f.rating } : {}),
      ...(f.sort === 'newest' || f.sort === 'oldest' ? { sort: f.sort } : {}),
      ...(typeof f.min_width === 'number' ? { min_width: integer(f.min_width) } : {}),
      ...(typeof f.min_height === 'number' ? { min_height: integer(f.min_height) } : {}),
    }),
  });
}

function mapTrashEntry(raw: unknown): TrashEntry {
  const r = record(raw);
  return Object.freeze({
    postId: integer(r.post_id),
    generation: integer(r.generation),
    deletedAt: string(r.deleted_at),
    restorable: bool(r.restorable),
    expiresAt: typeof r.expires_at === 'string' ? r.expires_at : null,
  });
}

function mapCharacterSummary(raw: unknown): CharacterSummary {
  const r = record(raw);
  return Object.freeze({
    id: uuid(r.id),
    name: string(r.name),
    aliases: Object.freeze(array(r.aliases ?? []).map(string)),
    works: Object.freeze(array(r.works ?? []).map(string)),
    coverAssetId: r.cover_asset_id === '' || r.cover_asset_id == null ? null : uuid(r.cover_asset_id),
    coverRevision: r.cover_revision == null ? null : integer(r.cover_revision),
  });
}

function optCursor(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function createCoreLibraryExtensionsAPI(http: JsonClient & Partial<Pick<WritableJsonClient, 'patch'>>) {
  return {
    async setFavorite(postId: number, favorite: boolean, context?: RequestContext): Promise<FavoriteResult> {
      if (!Number.isSafeInteger(postId) || postId < 1) throw new AppError('validation', '無效的圖片 ID。');
      const r = record(await http.post(`/core/v1/posts/${postId}/favorite`, { favorite }, context));
      return { postId: integer(r.post_id), isFavorite: bool(r.is_favorite) };
    },
    async listPools(query: { q?: string; limit?: number; cursor?: string } = {}, context?: RequestContext) {
      const r = record(await http.get('/core/v1/pools', {
        ...(query.q !== undefined ? { q: query.q } : {}),
        limit: query.limit ?? 20,
        ...(query.cursor ? { cursor: query.cursor } : {}),
      }, context));
      return { items: array(r.items).map(mapPool), next: optCursor(r.next) };
    },
    async getPool(id: number, context?: RequestContext): Promise<ManagedPool> {
      if (!Number.isSafeInteger(id) || id < 1) throw new AppError('validation', '無效的圖集 ID。');
      return mapPool(await http.get(`/core/v1/pools/${id}`, undefined, context));
    },
    async createPool(input: { name: string; coverPostId?: number | null; postIds: readonly number[]; idempotencyKey: string }, context?: RequestContext): Promise<ManagedPool> {
      if (!input.name.trim() || input.name.length > 100) throw new AppError('validation', '圖集名稱需為 1 到 100 字元。');
      if (input.postIds.length > 500) throw new AppError('validation', '手動圖集最多 500 張圖片。');
      return mapPool(await http.post('/core/v1/pools', {
        name: input.name.trim(),
        cover_post_id: input.coverPostId ?? null,
        post_ids: [...new Set(input.postIds)],
        idempotency_key: input.idempotencyKey,
      }, context));
    },
    async updatePool(id: number, input: { name: string; coverPostId?: number | null; postIds: readonly number[]; generation: number }, context?: RequestContext): Promise<ManagedPool> {
      if (!http.patch) throw new AppError('unsupported', '目前環境不支援更新圖集。');
      return mapPool(await http.patch(`/core/v1/pools/${id}`, {
        name: input.name.trim(),
        cover_post_id: input.coverPostId ?? null,
        post_ids: [...new Set(input.postIds)],
        generation: input.generation,
      }, context));
    },
    async listSmartCollections(query: { q?: string; limit?: number; cursor?: string } = {}, context?: RequestContext) {
      const r = record(await http.get('/core/v1/smart-collections', {
        ...(query.q !== undefined ? { q: query.q } : {}),
        limit: query.limit ?? 20,
        ...(query.cursor ? { cursor: query.cursor } : {}),
      }, context));
      return { items: array(r.items).map(mapSmartCollection), next: optCursor(r.next) };
    },
    async getSmartCollection(id: number, context?: RequestContext): Promise<SmartCollection> {
      return mapSmartCollection(await http.get(`/core/v1/smart-collections/${id}`, undefined, context));
    },
    async createSmartCollection(input: { name: string; filters: SmartCollectionFilters; idempotencyKey: string }, context?: RequestContext): Promise<SmartCollection> {
      if (!input.name.trim() || input.name.length > 100) throw new AppError('validation', '智慧圖集名稱需為 1 到 100 字元。');
      return mapSmartCollection(await http.post('/core/v1/smart-collections', {
        name: input.name.trim(),
        filters: input.filters,
        idempotency_key: input.idempotencyKey,
      }, context));
    },
    async updateSmartCollection(id: number, input: { name: string; filters: SmartCollectionFilters; generation: number }, context?: RequestContext): Promise<SmartCollection> {
      if (!http.patch) throw new AppError('unsupported', '目前環境不支援更新智慧圖集。');
      return mapSmartCollection(await http.patch(`/core/v1/smart-collections/${id}`, {
        name: input.name.trim(),
        filters: input.filters,
        generation: input.generation,
      }, context));
    },
    async listTrash(query: { limit?: number; cursor?: string } = {}, context?: RequestContext) {
      const r = record(await http.get('/core/v1/trash', {
        limit: query.limit ?? 20,
        ...(query.cursor ? { cursor: query.cursor } : {}),
      }, context));
      return { items: array(r.items).map(mapTrashEntry), next: optCursor(r.next) };
    },
    async softDeletePost(postId: number, reason: string, idempotencyKey: string, context?: RequestContext): Promise<TrashEntry> {
      return mapTrashEntry(await http.post(`/core/v1/posts/${postId}/soft-delete`, {
        reason,
        idempotency_key: idempotencyKey,
      }, context));
    },
    async restoreTrash(postId: number, generation: number, context?: RequestContext): Promise<TrashRestoreResult> {
      const r = record(await http.post(`/core/v1/trash/${postId}/restore`, { generation }, context));
      return {
        postId: integer(r.post_id),
        restored: bool(r.restored),
        analysisState: string(r.analysis_state),
      };
    },
  };
}

export function createBackendUxExtensionsAPI(http: JsonClient) {
  return {
    async listDuplicateGroups(query: { limit?: number; cursor?: string } = {}, context?: RequestContext) {
      const r = record(await http.get('/v1/duplicate-groups', {
        limit: query.limit ?? 20,
        ...(query.cursor ? { cursor: query.cursor } : {}),
      }, context));
      const items: DuplicateGroup[] = array(r.items).map(entry => {
        const g = record(entry);
        const reason = g.reason;
        if (reason !== 'exact' && reason !== 'similar') return invalidResponse();
        return Object.freeze({
          id: uuid(g.id),
          version: string(g.version),
          reason,
          members: Object.freeze(array(g.members).map(m => {
            const mr = record(m);
            return Object.freeze({ assetId: uuid(mr.asset_id), revision: integer(mr.revision) });
          })),
        });
      });
      return { items, next: optCursor(r.next) };
    },
    async resolveDuplicateGroup(id: string, version: string, resolution: DuplicateResolution, context?: RequestContext) {
      const safeId = uuid(id);
      const r = record(await http.post(`/v1/duplicate-groups/${safeId}/resolution`, { version, resolution }, context));
      return { id: uuid(r.id), resolution: string(r.resolution) as DuplicateResolution };
    },
    async listJobAttention(query: { postId?: number; reason?: 'uncertain' | 'approval' | 'retryable'; limit?: number; cursor?: string } = {}, context?: RequestContext) {
      const r = record(await http.get('/v1/jobs/attention', {
        ...(query.postId !== undefined ? { post_id: query.postId } : {}),
        ...(query.reason ? { reason: query.reason } : {}),
        limit: query.limit ?? 20,
        ...(query.cursor ? { cursor: query.cursor } : {}),
      }, context));
      const items: JobAttentionItem[] = array(r.items).map(entry => {
        const item = record(entry);
        return Object.freeze({
          assetId: uuid(item.asset_id),
          revision: integer(item.revision),
          postId: item.post_id == null ? null : integer(item.post_id),
          jobCount: integer(item.job_count),
          reasons: Object.freeze(array(item.reasons).map(string)),
        });
      });
      return { items, next: optCursor(r.next), totalImages: integer(r.total_images) };
    },
    async listCharacters(query: { q?: string; limit?: number; cursor?: string } = {}, context?: RequestContext) {
      const r = record(await http.get('/v1/characters', {
        ...(query.q !== undefined ? { q: query.q } : {}),
        limit: query.limit ?? 20,
        ...(query.cursor ? { cursor: query.cursor } : {}),
      }, context));
      return { items: array(r.items).map(mapCharacterSummary), next: optCursor(r.next) };
    },
    async getCharacter(id: string, query: { withId?: string; limit?: number; cursor?: string } = {}, context?: RequestContext): Promise<CharacterDetail> {
      const safeId = uuid(id);
      const r = record(await http.get(`/v1/characters/${safeId}`, {
        ...(query.withId ? { with: uuid(query.withId) } : {}),
        limit: query.limit ?? 20,
        ...(query.cursor ? { cursor: query.cursor } : {}),
      }, context));
      const summary = mapCharacterSummary(r);
      const img = record(r.images ?? { items: [], next: null });
      return Object.freeze({
        ...summary,
        related: Object.freeze(array(r.related ?? []).map(mapCharacterSummary)),
        images: Object.freeze({
          items: Object.freeze(array(img.items).map(m => {
            const mr = record(m);
            return Object.freeze({ assetId: uuid(mr.asset_id), revision: integer(mr.revision) });
          })),
          next: optCursor(img.next),
        }),
      });
    },
  };
}
