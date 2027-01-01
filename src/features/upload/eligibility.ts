/** Upload & batch analysis eligibility helpers (B09, B11, B12). */

export type UploadAnalysisEligibility =
  | 'storage_and_analysis'
  | 'storage_only_analysis_limit_exceeded'
  | 'exceeds_storage_limit'
  | 'limit_unknown';

export const NATIVE_ANALYSIS_MAX_BYTES = 16 * 1024 * 1024; // 16 MiB

export function classifyUploadEligibility(
  fileSizeBytes: number,
  storageLimitBytes: number | null,
  analysisLimitBytes: number | null = NATIVE_ANALYSIS_MAX_BYTES,
): UploadAnalysisEligibility {
  if (storageLimitBytes === null || !Number.isFinite(storageLimitBytes) || storageLimitBytes <= 0) {
    return 'limit_unknown';
  }
  if (fileSizeBytes > storageLimitBytes) return 'exceeds_storage_limit';
  if (analysisLimitBytes !== null && fileSizeBytes > analysisLimitBytes) {
    return 'storage_only_analysis_limit_exceeded';
  }
  return 'storage_and_analysis';
}

export function uploadEligibilityLabel(status: UploadAnalysisEligibility): string {
  switch (status) {
    case 'storage_and_analysis':
      return '可儲存，也可繼續分析';
    case 'storage_only_analysis_limit_exceeded':
      return '可儲存，這條分析路徑超過上限';
    case 'exceeds_storage_limit':
      return '超過儲存上限，無法上傳';
    case 'limit_unknown':
      return '上限待確認';
  }
}

export function partitionBatchEligible<T extends { id: string; eligible: boolean }>(
  items: readonly T[],
  selectedIds: ReadonlySet<string>,
): { eligible: T[]; ineligible: T[] } {
  const seen = new Set<string>();
  const eligible: T[] = [];
  const ineligible: T[] = [];
  for (const item of items) {
    if (!selectedIds.has(item.id) || seen.has(item.id)) continue;
    seen.add(item.id);
    if (item.eligible) eligible.push(item);
    else ineligible.push(item);
  }
  return { eligible, ineligible };
}

export type ImageProcessingStage =
  | 'stored_not_analyzed'
  | 'pending_verification'
  | 'running'
  | 'completed'
  | 'failed';

export function imageProcessingStageLabel(stage: ImageProcessingStage): string {
  switch (stage) {
    case 'stored_not_analyzed':
      return '圖片已儲存，尚未分析';
    case 'pending_verification':
      return '分析狀態待查證';
    case 'running':
      return '分析進行中';
    case 'completed':
      return '已有分析結果';
    case 'failed':
      return '分析失敗';
  }
}
