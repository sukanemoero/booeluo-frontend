import type { Target, TextResult, TextResultSet, TextSpace } from './live.ts';

export const emptyTarget: Target = { spaceId: '', profileId: '', scopes: [] };
export const isUUID = (v: string) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
export function validRevision(value: string): boolean {
  return /^[1-9][0-9]*$/.test(value) && Number.isSafeInteger(Number(value));
}
export function querySpaces(spaces: readonly TextSpace[], multi = false): TextSpace[] {
  return spaces.filter(s => s.profiles.length > 0 && s.documents.some(scope => !multi || scope !== 'region'));
}

/** Only auto-fill unset choices. A stale explicit selection must be rejected or reset. */
export function resolveTarget(spaces: readonly TextSpace[], draft: Target, multi = false): Target {
  const valid = querySpaces(spaces, multi);
  const space = draft.spaceId ? valid.find(s => s.id === draft.spaceId) : valid[0];
  if (!space) return draft.spaceId ? draft : emptyTarget;
  const documents = space.documents.filter(s => !multi || s !== 'region');
  return {
    spaceId: space.id,
    profileId: draft.profileId || space.profiles[0] || '',
    scopes: draft.scopes.length ? draft.scopes : documents.slice(0, 1),
  };
}

/** Choose distinct defaults for multi-space searches without replacing explicit IDs. */
export function resolveMultiTargets(spaces: readonly TextSpace[], drafts: readonly Target[]): Target[] {
  const used = new Set(drafts.map(t => t.spaceId).filter(Boolean));
  return drafts.map(draft => {
    const available = draft.spaceId ? spaces : spaces.filter(s => !used.has(s.id));
    const target = resolveTarget(available, draft, true);
    if (target.spaceId) used.add(target.spaceId);
    return target;
  });
}

export function rawNumber(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : '未提供';
}

export type ResultPresentation = Readonly<{
  index: number | null;
  coverage: 'complete' | 'partial' | 'none' | 'unknown';
}>;

/** Do not infer calibrated relevance from a distance, RRF, or reranker output.
 * Only a server-declared Adaptive retrieval bound already lies in [0, 1].
 * This function is presentation-only; it does not sort, stretch, or filter. */
export function presentResult(set: Pick<TextResultSet, 'adaptive' | 'rankingSource'>, item: Pick<TextResult, 'assessment'>): ResultPresentation {
  const a = item.assessment;
  const score = a?.rankingScore;
  const coverage = a?.coverage;
  const bounded = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
  return {
    index: set.adaptive && set.rankingSource === 'retrieval' && bounded(score) ? Math.round(score * 100) : null,
    coverage: !bounded(coverage) ? 'unknown' : coverage === 0 ? 'none' : coverage >= 1 - 1e-9 ? 'complete' : 'partial',
  };
}
