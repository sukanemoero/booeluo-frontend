import type { AssetRef, MediaRef, MutationOutcome, Page, PageRequest, PostRef, RequestContext } from '../../core/contracts.ts';
export type Post = Readonly<{
  ref: PostRef;
  asset: AssetRef | null;
  tags: readonly string[];
  source: string | null;
  rating: 'safe' | 'questionable' | 'explicit' | 'unknown';
  width: number | null;
  height: number | null;
  format: string | null;
  createdAt: string | null;
  thumbnail: MediaRef | null;
  /** Authorized server routes, not a claim that a native Booru post passed the upload scanner. */
  media?: Readonly<{ preview: string | null; sample: string | null; original: string | null }>;
}>;
export type PostQuery = PageRequest & Readonly<{
  tags: string;
  sort: 'newest' | 'oldest';
  collection?: 'favorites';
}>;
export type Tag = Readonly<{
  name: string;
  kind: string;
  postCount: number | null;
}>;
export type Pool = Readonly<{
  id: string;
  name: string;
  postCount: number | null;
}>;
export type HistoryEntry = Readonly<{
  id: string;
  action: string;
  createdAt: string;
  post: PostRef | null;
}>;
export interface LibraryAPI {
  listPosts(query: PostQuery, context?: RequestContext): Promise<Page<Post>>;
  getPost(ref: PostRef, context?: RequestContext): Promise<Post>;
  listTags(query: PageRequest & {
    search: string;
  }, context?: RequestContext): Promise<Page<Tag>>;
  listPools(query: PageRequest, context?: RequestContext): Promise<Page<Pool>>;
  listHistory(query: PageRequest, context?: RequestContext): Promise<Page<HistoryEntry>>;
  updateMetadata(ref: PostRef, intent: {
    expectedRevision: string;
    tags: readonly string[];
    source: string | null;
  }, context?: RequestContext): Promise<MutationOutcome<Post>>;
  setFavorite(ref: PostRef, intent: {
    favorite: boolean;
  }, context?: RequestContext): Promise<MutationOutcome<{
    favorite: boolean;
  }>>;
}
