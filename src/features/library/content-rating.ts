import type { ContentRatingDisplay, ContentRatingSummary } from './contract.ts';

export { readContentRating, contentRatingLabel } from '../../core/content-rating.ts';

export type NativeRating = 'safe' | 'questionable' | 'explicit' | 'unknown' | null;

/** UI-only; the server remains authoritative about permission to read media. */
export function concealContentRating(
  summary: ContentRatingSummary | null | undefined,
  mode: ContentRatingDisplay,
  nativeRating?: NativeRating,
): boolean {
  if (mode === 'show') return false;
  const ai = summary && summary.analysisState === 'succeeded' ? summary.rating : null;
  const signals = [nativeRating ?? null, ai];
  if (signals.some(x => x === 'questionable' || x === 'explicit')) return true;
  if (mode === 'conceal_unrated') {
    return !signals.some(x => x === 'safe' || x === 'general' || x === 'sensitive');
  }
  return false;
}

export function concealReason(
  summary: ContentRatingSummary | null | undefined,
  nativeRating?: NativeRating,
): string {
  const aiHigh = summary?.analysisState === 'succeeded' && (summary.rating === 'questionable' || summary.rating === 'explicit');
  const nativeHigh = nativeRating === 'questionable' || nativeRating === 'explicit';
  if (nativeHigh && aiHigh) return '原圖與 AI 分級為 Q/E';
  if (nativeHigh) return '依原圖分級遮蔽';
  if (aiHigh) return '依 AI 分級遮蔽';
  return '尚未完成分級，依偏好遮蔽';
}
