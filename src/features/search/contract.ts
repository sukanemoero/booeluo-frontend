import type { Page, PostRef, RequestContext } from '../../core/contracts.ts';
export type VectorSpaceRef = Readonly<{
  spaceId: string;
  profileId: string;
  metric: 'cosine' | 'dot_product' | 'euclidean';
  revision: string;
}>;
export type SearchQuery = Readonly<{
  mode: 'text';
  text: string;
  space: VectorSpaceRef;
  limit: number;
}> | Readonly<{
  mode: 'image' | 'region';
  post: PostRef;
  regionId: string | null;
  space: VectorSpaceRef;
  limit: number;
}>;
export type SearchResult = Readonly<{
  post: PostRef;
  score: number;
  scoreKind: 'similarity' | 'distance';
  space: VectorSpaceRef;
}>;
export interface SearchAPI {
  listSpaces(context?: RequestContext): Promise<readonly VectorSpaceRef[]>;
  search(query: SearchQuery, context?: RequestContext): Promise<Page<SearchResult>>;
}
