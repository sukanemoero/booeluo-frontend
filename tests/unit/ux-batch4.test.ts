import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyUploadEligibility,
  uploadEligibilityLabel,
  partitionBatchEligible,
  imageProcessingStageLabel,
} from '../../src/features/upload/eligibility.ts';
import { partitionSuggestedTags, buildAdoptionDelta } from '../../src/features/library/tag-adoption.ts';

test('B09: 17 MiB file under 20 MiB storage limit / 16 MiB analysis limit is marked storage-only', () => {
  const mib = 1024 * 1024;
  const status = classifyUploadEligibility(17 * mib, 20 * mib, 16 * mib);
  assert.equal(status, 'storage_only_analysis_limit_exceeded');
  assert.equal(uploadEligibilityLabel(status), '可儲存，這條分析路徑超過上限');
  assert.equal(classifyUploadEligibility(10 * mib, 20 * mib, 16 * mib), 'storage_and_analysis');
  assert.equal(classifyUploadEligibility(21 * mib, 20 * mib, 16 * mib), 'exceeds_storage_limit');
});

test('B11: batch selection partitions 12 selected items into 10 eligible and 2 ineligible', () => {
  const items = Array.from({ length: 12 }, (_, i) => ({ id: String(i + 1), eligible: i < 10 }));
  const selected = new Set(items.map(i => i.id));
  const result = partitionBatchEligible(items, selected);
  assert.equal(result.eligible.length, 10);
  assert.equal(result.ineligible.length, 2);
});

test('B12: image processing stage labels distinguish stored-not-analyzed and pending verification', () => {
  assert.equal(imageProcessingStageLabel('stored_not_analyzed'), '圖片已儲存，尚未分析');
  assert.equal(imageProcessingStageLabel('pending_verification'), '分析狀態待查證');
});

test('B13: selective AI tag adoption skips existing tags and rejects stale snapshot selections', () => {
  const partition = partitionSuggestedTags(['a'], ['a', 'b', 'c', '-bad']);
  assert.deepEqual(partition.existing, ['a']);
  assert.deepEqual(partition.adoptable, ['b', 'c']);
  assert.deepEqual(partition.invalid, ['-bad']);

  assert.deepEqual(buildAdoptionDelta('s1', 's1', partition.adoptable, new Set(['c'])), ['c']);
  assert.equal(buildAdoptionDelta('s1', 's2', partition.adoptable, new Set(['c'])), null);
});
