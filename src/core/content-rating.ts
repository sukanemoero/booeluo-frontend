/** Bounded Processing evidence, shared by library and analysis. Never native
 * Booru tags, a security decision or an authorization result. */
export type ContentRating = 'general' | 'sensitive' | 'questionable' | 'explicit';
export const contentRatingCategories = Object.freeze(['adult_content', 'nudity', 'sexual_activity', 'sexualized_attire', 'sexual_suggestiveness'] as const);
export type ContentRatingCategory = typeof contentRatingCategories[number];
export type ContentRatingSummary = Readonly<{
  rating: ContentRating;
  analysisState: 'not_started' | 'succeeded' | 'failed';
  detailState: 'not_started' | 'skipped' | 'succeeded' | 'failed';
  schemaVersion: 1;
  /** Omitted for legacy/malformed/no projected categories; not a failure. */
  categories?: readonly ContentRatingCategory[];
}>;

export function isContentRatingCategory(value: unknown): value is ContentRatingCategory {
  return contentRatingCategories.some(category => category === value);
}
function readCategories(value: unknown): readonly ContentRatingCategory[] | undefined {
  if (!Array.isArray(value) || !value.length || value.length > contentRatingCategories.length ||
      !value.every(isContentRatingCategory) || new Set(value).size !== value.length) return undefined;
  return Object.freeze([...value].sort());
}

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
  // Optional category corruption must not erase a valid grade. Follow the
  // backend's exact vocabulary and suppress categories for incomplete/low grades.
  const categories = analysisState === 'succeeded' && detailState === 'succeeded' ? readCategories(raw.categories) : undefined;
  return { rating, analysisState, detailState, schemaVersion: 1, ...(categories ? { categories } : {}) };
}

export function contentRatingLabel(summary: ContentRatingSummary | null | undefined): string {
  if (!summary) return 'AI：分級未提供';
  if (summary.analysisState === 'not_started') return 'AI：General（預設，尚未分析）';
  if (summary.analysisState === 'failed') return 'AI：General（預設，分析失敗）';
  const names = { general: 'General', sensitive: 'Sensitive', questionable: 'Questionable', explicit: 'Explicit' } as const;
  return `AI：${names[summary.rating]}${summary.detailState === 'failed' ? '（細部分類失敗）' : ''}`;
}

/** One contribution, not an assertion that the label is active or adopted. */
export type RatingTagEvidence = Readonly<{
  category: ContentRatingCategory;
  source: 'model_category' | 'normalized_vision_tag' | null;
  normalizedFrom: string | null;
}>;

/** The caller validates source kind and score semantics. Do not infer origin
 * from a tag name. Only the exact backend alias vocabulary is accepted. */
export function readRatingTagEvidence(value: unknown, category: unknown): RatingTagEvidence | null {
  const raw = object(value);
  if (!raw || raw.origin !== 'content_rating' || !isContentRatingCategory(category)) return null;
  if (raw.category_source === 'model_category') return { category, source: 'model_category', normalizedFrom: null };
  const alias = raw.normalized_from;
  if (raw.category_source === 'normalized_vision_tag' && typeof alias === 'string' &&
      (alias === category || (category === 'nudity' && (alias === 'nude' || alias === 'naked')) ||
       (category === 'sexual_suggestiveness' && alias === 'suggestive_pose'))) {
    return { category, source: 'normalized_vision_tag', normalizedFrom: alias };
  }
  return { category, source: null, normalizedFrom: null };
}

/** A default General on failed/not-started analysis is not a verified grade. */
export function verifiedContentRating(summary:ContentRatingSummary|null|undefined):ContentRating|'unknown' {
  return summary?.analysisState==='succeeded'?summary.rating:'unknown';
}
