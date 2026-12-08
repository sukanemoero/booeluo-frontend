import type { AssetRef, RequestContext } from '../../core/contracts.ts';
export type RegionRecord = Readonly<{ id: string; key: string; label: string; box: Readonly<Record<string, number>>; synthetic: boolean; scoreKind: string; rawScore: number | null }>;
export type RegionSet = Readonly<{ id: string; asset: AssetRef; detectorId: string; contractVersion: string; outcome: 'not_selected' | 'empty' | 'expanded'; synthetic: boolean; regions: readonly RegionRecord[] }>;
export interface RegionReadPort {
  listRegions(asset: AssetRef, limit: number, context?: RequestContext): Promise<readonly RegionSet[]>;
}
export type ComparisonJudgment = Readonly<{ verdict: 'likely_same' | 'likely_different' | 'inconclusive'; modelConfidenceUncalibrated: number | null; evidence: readonly string[] }>;
export type ComparisonPair = Readonly<{ id: string; target: AssetRef; outcome: string; character: ComparisonJudgment | null; work: ComparisonJudgment | null }>;
export type ComparisonRun = Readonly<{ id: string; origin: AssetRef; contractVersion: string; outcome: string; pairs: readonly ComparisonPair[] }>;
export interface ComparisonReadPort {
  /** API is asset-scoped, not revision-filtered. Each run records its own revision. */
  listComparisons(assetId: string, limit: number, context?: RequestContext): Promise<Readonly<{ runs: readonly ComparisonRun[]; hiddenPairs: number }>>;
}
