import type { AssetRef, MutationOutcome, RequestContext } from '../../core/contracts.ts';
export type AtlasProjection = Readonly<{ id: string; spaceId: string; algorithm: string; status: 'ready' | 'insufficient_data'; hiddenPoints: number; minPoints: number; points: readonly Readonly<{ embeddingId: string; asset: AssetRef; x: number; y: number }>[] }>;
import type { KnowledgeSpace } from '../../core/knowledge-spaces.ts';
export interface AtlasAPI {
  listSpaces(context?:RequestContext):Promise<readonly KnowledgeSpace[]>;
  getProjection(id: string, context?: RequestContext): Promise<AtlasProjection>;
  /** Creation is an explicit administrator operation; no implicit recompute. */
  createProjection(intent: Readonly<{ spaceId: string; scopes?: readonly ('full' | 'region' | 'text' | 'enriched')[] }>, context?: RequestContext): Promise<MutationOutcome<AtlasProjection>>;
}
