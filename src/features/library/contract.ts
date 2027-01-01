import type { AssetRef, MediaRef, MutationOutcome, Page, PageRequest, PostRef, RequestContext } from '../../core/contracts.ts';
import type { Snapshot } from '../analysis/index.ts';
import type { ContentRatingSummary } from '../../core/content-rating.ts';
export type { ContentRating, ContentRatingSummary } from '../../core/content-rating.ts';
/** In-memory library preview preference, never an authorization decision. */
export type ContentRatingDisplay = 'show' | 'conceal_high' | 'conceal_unrated';
/** Shared labels and values for Settings and the compact gallery shortcut. */
export const contentRatingDisplayOptions = [
  { value: 'show', label: '顯示所有圖片（預設）', shortLabel: '全部顯示' },
  { value: 'conceal_high', label: '遮蔽成人及疑似成人內容（Q/E）', shortLabel: '遮蔽 Q/E' },
  { value: 'conceal_unrated', label: '同時遮蔽尚未完成分級的圖片', shortLabel: '遮蔽 Q/E 與未分級' },
] as const satisfies readonly {value:ContentRatingDisplay;label:string;shortLabel:string}[];
export type ContentRatingDisplayProps = Readonly<{
  ratingDisplay: ContentRatingDisplay;
  onRatingDisplayChange: (mode: ContentRatingDisplay) => void;
}>;
export type EditOperation = Readonly<{ supported: boolean; reason: string | null; concurrency: string | null }>;
export type PostSort = 'newest' | 'oldest' | 'score' | 'score_asc' | 'mpixels' | 'mpixels_asc' | 'landscape' | 'portrait' | 'change' | 'change_desc' | 'random';
export type MetadataEdit = Readonly<{ expectedChange?: number | null; expectedTagDigest?: string | null; idempotencyKey?: string; addTags: readonly string[]; removeTags: readonly string[]; source?: string; rating?: 'safe' | 'questionable' | 'explicit' }>;
export type Post = Readonly<{
  ref: PostRef;
  asset: AssetRef | null;
  tags: readonly string[];
  source: string | null;
  rating: 'safe' | 'questionable' | 'explicit' | 'unknown';
  /** Optional Processing metadata. Missing is not a completed General rating. */
  nsfw?: ContentRatingSummary | null;
  width: number | null;
  height: number | null;
  format: string | null;
  createdAt: string | null;
  thumbnail: MediaRef | null;
  change?: number | null;
  tagDigest?: string | null;
  status?: string | null;
  score?: number | null;
  isFavorite?: boolean | null;
  tagTypes?: Readonly<Record<string, string>>;
  edits?: Readonly<Record<string, EditOperation>>;
  /** Authorized server routes, not a claim that a native Booru post passed the upload scanner. */
  media?: Readonly<{ preview: string | null; sample: string | null; original: string | null }>;
}>;
export type PostQuery = PageRequest & Readonly<{
  tags: string;
  sort: PostSort;
  collection?: 'favorites';
  rating?: 's' | 'q' | 'e';
  match?: 'exact' | 'contains';
  exclude?: string;
  minWidth?: number;
  minHeight?: number;
}>;
export type Tag = Readonly<{
  name: string;
  kind: string;
  aliases?: readonly string[];
  postCount: number | null;
}>;
export type Pool = Readonly<{
  id: string;
  name: string;
  postCount: number | null;
}>;
export type PoolDetail = Pool & Readonly<{ description: string | null; posts: Page<Post> }>;
export type HistoryEntry = Readonly<{
  id: string;
  action: string;
  jobId?: string;
  plan?: string;
  createdAt: string;
  post: PostRef | null;
}>;
/** Core-owned source, with explicit Backend execution readiness. */
export type NativeMediaLink = Readonly<{
  state: 'linked' | 'unlinked';
  assetId: string | null;
  assetRevision: number | null;
  generation: number | null;
  postId: string;
  ingestionId: string;
  sha256: string;
  analysisReady: boolean;
  transferApproved: boolean | null;
  snapshot: Snapshot | null;
}>;
export type NativeSimilarityRequest = Readonly<{resourceId:number;revisionId:number;role:'semantic'|'affective'|'embedding';topK:number}>;
export type NativeSimilarityResult = Readonly<{
  originPostId:string;resourceId:number;revisionId:number;role:NativeSimilarityRequest['role'];complete:boolean;
  hits:readonly Readonly<{postId:string;distance:number}>[];
}>;
export interface LibraryAPI {
  readonly corePosts?: boolean;
  nativeSimilar?(ref:PostRef,request:NativeSimilarityRequest,context?:RequestContext):Promise<NativeSimilarityResult>;
  getNativeMediaLink?(ref: PostRef, context?: RequestContext): Promise<NativeMediaLink>;
  linkNativeMedia?(ref: PostRef, context?: RequestContext): Promise<NativeMediaLink>;
  setNativeTransferApproval?(ref: PostRef, expected: NativeMediaLink, active: boolean, context?: RequestContext): Promise<void>;
  listPosts(query: PostQuery, context?: RequestContext): Promise<Page<Post>>;
  getPost(ref: PostRef, context?: RequestContext): Promise<Post>;
  listTags(query: PageRequest & {
    search: string;
    order?: 'count' | 'name' | 'date';
  }, context?: RequestContext): Promise<Page<Tag>>;
  listPools(query: PageRequest & { search?: string }, context?: RequestContext): Promise<Page<Pool>>;
  getPool(id: string, query: PageRequest, context?: RequestContext): Promise<PoolDetail>;
  listHistory(query: PageRequest, context?: RequestContext): Promise<Page<HistoryEntry>>;
  updateMetadata(ref: PostRef, intent: MetadataEdit, context?: RequestContext): Promise<MutationOutcome<Post>>;
  setFavorite(ref: PostRef, intent: {
    favorite: boolean;
  }, context?: RequestContext): Promise<MutationOutcome<{
    favorite: boolean;
  }>>;
}
