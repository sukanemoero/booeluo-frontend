import type { ContentRatingDisplay, ContentRatingSummary } from './contract.ts';

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

/** Optional, versioned Processing metadata must never break a native post read. */
export function readContentRating(metadata: unknown): ContentRatingSummary | null {
  const raw = object(object(metadata)?.nsfw);
  if (!raw || raw.schema_version !== 1) return null;
  const rating = raw.rating;
  const analysisState = raw.analysis_state;
  const detailState = raw.detail_state;
  if (rating !== 'general' && rating !== 'sensitive' && rating !== 'questionable' && rating !== 'explicit') return null;
  if (analysisState === 'not_started' || analysisState === 'failed') {
    if (rating !== 'general' || detailState !== 'not_started') return null;
  } else if (analysisState === 'succeeded') {
    if (rating === 'general' || rating === 'sensitive') {
      if (detailState !== 'skipped') return null;
    } else if (detailState !== 'succeeded' && detailState !== 'failed') return null;
  } else return null;
  return { rating, analysisState, detailState, schemaVersion: 1 };
}

/** UI-only; the server remains authoritative about permission to read media. */
export function concealContentRating(summary: ContentRatingSummary | null | undefined, mode: ContentRatingDisplay): boolean {
  if (mode === 'show') return false;
  if (!summary || summary.analysisState !== 'succeeded') return mode === 'conceal_unrated';
  return summary.rating === 'questionable' || summary.rating === 'explicit';
}

export function contentRatingLabel(summary: ContentRatingSummary | null | undefined): string {
  if (!summary) return 'AI：分級未提供';
  if (summary.analysisState === 'not_started') return 'AI：General（預設，尚未分析）';
  if (summary.analysisState === 'failed') return 'AI：General（預設，分析失敗）';
  const names = { general: 'General', sensitive: 'Sensitive', questionable: 'Questionable', explicit: 'Explicit' } as const;
  return `AI：${names[summary.rating]}${summary.detailState === 'failed' ? '（細部分類失敗）' : ''}`;
}
