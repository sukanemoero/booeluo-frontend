import test from 'node:test';
import assert from 'node:assert/strict';
import { planRegionCrop, regionCropSource, validRegionGeometry, REGION_CROP_THUMB_EDGE, REGION_CROP_EXPANDED_EDGE } from '../../src/features/analysis/region-crop.ts';
import type { AssetSummary, RegionSet } from '../../src/features/analysis/evidence-model.ts';

const id = '00000000-0000-4000-8000-000000000001';
const setId = '00000000-0000-4000-8000-000000000002';
const regionId = '00000000-0000-4000-8000-000000000003';
const original = `/v1/assets/${id}/media/original`;
const asset: AssetSummary = { id, currentRevision: 2, generation: 1, lifecycle: 'active', revisions: [
  { revision: 1, lifecycle: 'superseded', storageState: 'stored', sizeBytes: 100 },
  { revision: 2, lifecycle: 'active', storageState: 'stored', sizeBytes: 100 },
], media: { original, sample: null, preview: null }, post: null, integrity: null,
  measurements: [], booruTags: null, technicalTags: [], writebackTags: [], jobs: [] };
const box = { x: 100, y: 200, w: 800, h: 400 };
const sets: readonly RegionSet[] = [{ id: setId, outcome: 'expanded', reason: null, detector: 'fixture', synthetic: false,
  detected: true, width: 1600, height: 1200, inputArtifactId: null, bindings: [], regions: [
    { id: regionId, label: 'face', box, score: null, scoreKind: 'none', synthetic: false, crop: null, embeddingStatus: null },
  ] }];

test('crop source is the authorized current stored original even without a backend crop output', () => {
  assert.equal(sets[0]?.regions[0]?.crop, null);
  assert.equal(regionCropSource(asset, 2, sets), original);
  assert.equal(regionCropSource(asset, 1, sets), null);
  assert.equal(regionCropSource(asset, null, sets), null);
  assert.equal(regionCropSource({ ...asset, lifecycle: 'quarantined' }, 2, sets), null);
  assert.equal(regionCropSource({ ...asset, revisions: [] }, 2, sets), null);
  assert.equal(regionCropSource({ ...asset, media: { ...asset.media, original: null, sample: `/v1/assets/${id}/media/sample` } }, 2, sets), null);
  assert.equal(regionCropSource({ ...asset, media: { ...asset.media, original: 'https://example.com/image.png' } }, 2, sets), null);
  assert.equal(regionCropSource(asset, 2, []), null);
});

test('crop coordinates stay in oriented original pixels and canvas sizes are bounded without upscaling', () => {
  const source = { width: 1600, height: 1200 };
  assert.deepEqual(planRegionCrop(source, box, 1600, 1200, REGION_CROP_THUMB_EDGE), { ...box, width: 384, height: 192 });
  assert.deepEqual(planRegionCrop(source, box, 1600, 1200, REGION_CROP_EXPANDED_EDGE), { ...box, width: 800, height: 400 });
  assert.deepEqual(planRegionCrop(source, { x: 1599, y: 1199, w: 1, h: 1 }, 1600, 1200, 384), { x: 1599, y: 1199, w: 1, h: 1, width: 1, height: 1 });
  assert.equal(planRegionCrop(source, box, 1200, 1600, 384), null);
  assert.equal(planRegionCrop(source, box, 800, 600, 384), null);
  assert.equal(planRegionCrop(source, box, 1600, 1200, 9999), null);
});

test('missing, invalid, out-of-bounds and excessive geometry are rejected, not clamped', () => {
  const source = { width: 1600, height: 1200 };
  for (const bad of [{ ...box, x: -1 }, { ...box, y: 0.5 }, { ...box, w: 0 }, { ...box, w: 1601 }, { ...box, y: 1199 }, { ...box, h: Infinity }]) {
    assert.equal(validRegionGeometry(source, bad), false);
    assert.equal(planRegionCrop(source, bad, 1600, 1200, 384), null);
  }
  assert.equal(validRegionGeometry({ width: null, height: 1200 }, box), false);
  assert.equal(validRegionGeometry({ width: 10000, height: 10000 }, box), false);
  assert.equal(validRegionGeometry({ width: 20000, height: 1000 }, box), false);
});
