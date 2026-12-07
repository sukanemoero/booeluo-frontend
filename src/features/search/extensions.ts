import type { AssetRef, RequestContext } from '../../core/contracts.ts';
import type { VectorSpaceRef } from './contract.ts';
/** Reserved semantic ports, grounded in the pinned S7b backend API. */
export type SearchScope = 'full' | 'region' | 'text' | 'enriched';
export type RerankIntent = Readonly<{ profileId: string; strategy: 'text_query' | 'caption_assisted'; query?: string; topN?: number; required: boolean; withImages: false }>;
export type TextOrigin = Readonly<{ text: string; space: VectorSpaceRef; scopes?: readonly SearchScope[] }>;
export type ImageOrigin = Readonly<{ asset: AssetRef; spaceId: string; originScope: 'full' | 'enriched'; scopes?: readonly SearchScope[] }>;
export type CandidateComponent = Readonly<{ origin: string; spaceId: string; rank: number; distance: number; metric: string; scope: SearchScope }>;
export type CandidateSet = Readonly<{
  id: string;
  rankingSource: string;
  ranking: readonly string[];
  candidates: readonly Readonly<{ id: string; asset: AssetRef; ordinal: number; components: readonly CandidateComponent[]; fusionScore: number | null }>[];
  hiddenCandidates: number;
  rerank: Readonly<{ status: 'succeeded' | 'fallback' | 'failed'; profileId: string; errorCode: string | null }> | null;
}>;
export interface SemanticSearchPort {
  searchText(origin: TextOrigin, topK: number, rerank?: RerankIntent, context?: RequestContext): Promise<CandidateSet>;
  searchImage(origin: ImageOrigin, topK: number, rerank?: RerankIntent, context?: RequestContext): Promise<CandidateSet>;
  getCandidateSet(id: string, context?: RequestContext): Promise<CandidateSet>;
}
export interface HybridSearchPort {
  searchHybrid(text: TextOrigin, image: ImageOrigin, topK: number, rerank?: RerankIntent, context?: RequestContext): Promise<CandidateSet>;
}
export interface RerankPort {
  rerankCandidateSet(id: string, intent: RerankIntent, context?: RequestContext): Promise<CandidateSet>;
}
