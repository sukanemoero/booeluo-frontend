import type { AssetRef, MutationOutcome, PostRef, RequestContext } from '../../core/contracts.ts';
export type Observation = Readonly<{
  id: string;
  value: string;
  provenance: 'ai' | 'metadata' | 'human';
  profileId: string | null;
  review: 'proposed' | 'accepted_by_policy' | 'human_confirmed' | 'rejected' | 'inconclusive';
  confidence: number | null;
}>;
export type AnalysisSnapshot = Readonly<{
  post: PostRef;
  asset: AssetRef | null;
  state: 'not_started' | 'running' | 'partial' | 'succeeded' | 'failed' | 'disabled' | 'blocked';
  observations: readonly Observation[];
  caption: string | null;
}>;
export interface AnalysisAPI {
  getAnalysis(ref: PostRef, context?: RequestContext): Promise<AnalysisSnapshot>;
  requestReprocessing(ref: PostRef, intent: {
    expectedRevision: string;
    steps: readonly ('recognition' | 'embedding')[];
  }, context?: RequestContext): Promise<MutationOutcome<{
    jobId: string;
  }>>;
}
