import type { MutationOutcome, RequestContext } from '../../core/contracts.ts';
export type ReviewState = 'open' | 'approved' | 'rejected';
export type ReviewKind = 'entity_merge' | 'entity_link';
export type ReviewOrder = 'oldest' | 'newest';
export type ReviewItem = Readonly<{
  id: string;
  kind: ReviewKind;
  nodeA: string;
  nodeB: string;
  state: ReviewState;
  createdAt: string;
  assetId?: string | null;
  revision?: number | null;
  decidedAt?: string | null;
  evidenceVersion?: string | null;
  hasUnreadEvidence?: boolean;
  payload: Readonly<Record<string, unknown>>;
}>;
export type ReviewListQuery = Readonly<{
  state: ReviewState;
  limit: number;
  cursor?: string | null;
  kind?: ReviewKind;
  order?: ReviewOrder;
  unread?: boolean;
}>;
export type EntityChange = Readonly<{ entityId: string; changeId: string | null }>;
export interface ReviewAPI {
  listItems(query: ReviewListQuery, context?: RequestContext): Promise<readonly ReviewItem[]>;
  listItemsPage?(query: ReviewListQuery, context?: RequestContext): Promise<{ items: readonly ReviewItem[]; next: string | null }>;
  getItem?(id: string, context?: RequestContext): Promise<ReviewItem>;
  decide(id: string, decision: 'approve' | 'reject', note?: string, context?: RequestContext, expectedEvidenceVersion?: string | null): Promise<MutationOutcome<ReviewItem>>;
  mergeEntities(intent: Readonly<{ from: string; into: string; note?: string }>, context?: RequestContext): Promise<MutationOutcome<EntityChange>>;
  splitEntity(id: string, intent: Readonly<{ displayName: string; aliases?: readonly Readonly<{ namespace: string; alias: string }>[]; edgeIds?: readonly string[]; note?: string }>, context?: RequestContext): Promise<MutationOutcome<EntityChange>>;
}
