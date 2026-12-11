import type { ContentRatingDisplay, ContentRatingSummary } from './contract.ts';

export { readContentRating, contentRatingLabel } from '../../core/content-rating.ts';

/** UI-only; the server remains authoritative about permission to read media. */
export function concealContentRating(summary: ContentRatingSummary | null | undefined, mode: ContentRatingDisplay): boolean {
  if (mode === 'show') return false;
  if (!summary || summary.analysisState !== 'succeeded') return mode === 'conceal_unrated';
  return summary.rating === 'questionable' || summary.rating === 'explicit';
}
