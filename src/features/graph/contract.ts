import type { KnowledgeSpace } from '../../core/knowledge-spaces.ts';
import type { MutationOutcome, RequestContext } from '../../core/contracts.ts';
export type GraphNode = Readonly<{ id: string; kind: 'image' | 'character' | 'work' | 'artist' | 'style' | 'concept'; assetId: string | null; displayName: string | null; anonymous: boolean; status: string }>;
export type GraphEdge = Readonly<{ id: string; from: string; to: string; relation: string; directed: boolean; origin: 'ai' | 'human' | 'booru_source'; status: string; scoreKind: string | null; rawScore: number | null; evidence: readonly Readonly<{ relation: string; refKind: string; refId: string }>[] }>;
export type Neighborhood = Readonly<{ center: string; hops: number; truncated: boolean; nodes: readonly GraphNode[]; edges: readonly GraphEdge[] }>;
export type SimilarityGeneration=Readonly<{generationId:string;edgeCount:number}>;
export interface GraphAPI {
  listSpaces(context?:RequestContext):Promise<readonly KnowledgeSpace[]>;
  rebuildSimilarity(spaceId:string,k:number,context?:RequestContext):Promise<MutationOutcome<SimilarityGeneration>>;
  getNeighborhood(nodeId: string, query: Readonly<{ hops: 1 | 2; maxNodes: number; maxEdges: number; relations?: readonly string[] }>, context?: RequestContext): Promise<Neighborhood>;
}
