import type { MutationOutcome, RequestContext } from '../../core/contracts.ts';
export type ReviewState = 'open' | 'approved' | 'rejected';
export type ReviewItem = Readonly<{ id: string; kind: 'entity_merge' | 'entity_link'; nodeA: string; nodeB: string; state: ReviewState; createdAt: string; assetId?: string | null; revision?: number | null; decidedAt?: string | null; payload: Readonly<Record<string, unknown>> }>;
export type EntityChange = Readonly<{ entityId: string; changeId: string | null }>;
export interface ReviewAPI {
  listItems(query: Readonly<{ state: ReviewState; limit: number }>, context?: RequestContext): Promise<readonly ReviewItem[]>;
  decide(id: string, decision: 'approve' | 'reject', note?: string, context?: RequestContext): Promise<MutationOutcome<ReviewItem>>;
  mergeEntities(intent: Readonly<{ from: string; into: string; note?: string }>, context?: RequestContext): Promise<MutationOutcome<EntityChange>>;
  splitEntity(id: string, intent: Readonly<{ displayName: string; aliases?: readonly Readonly<{ namespace: string; alias: string }>[]; edgeIds?: readonly string[]; note?: string }>, context?: RequestContext): Promise<MutationOutcome<EntityChange>>;
}
