import test from 'node:test';
import assert from 'node:assert/strict';
import { bindRuntimeNamespace } from '../../src/infrastructure/http/client.ts';
import { mapAsset, mapRegions } from '../../src/features/analysis/evidence-model.ts';
import { verifiedOriginal, regionCropSource } from '../../src/features/analysis/region-crop.ts';

test('managed generation preserves authorized original and crop artifact paths without relaxing revision checks', () => {
  const runtime = '0123456789abcdef0123456789abcdef';
  bindRuntimeNamespace(runtime);
  const id = '00000000-0000-4000-8000-000000000001';
  const setId = '00000000-0000-4000-8000-000000000002';
  const regionId = '00000000-0000-4000-8000-000000000003';
  const artifactId = '00000000-0000-4000-8000-000000000004';
  const original = '/v1/assets/' + id + '/media/original';
  const prefix = '/connection-runtime/' + runtime;
  const asset = mapAsset({
    id, current_revision: 2, generation: 1, lifecycle: 'active',
    revisions: [{ revision: 2, lifecycle: 'active', storage: { state: 'stored' } }],
    links: { media_original: original },
  }, id);
  const sets = mapRegions({ region_sets: [{
    id: setId, asset_id: id, revision: 2, outcome: 'expanded', detected: true,
    source_width: 1600, source_height: 1200, regions: [{
      id: regionId, set_id: setId, label: 'face', box: { x: 100, y: 100, w: 200, h: 200 },
      score_kind: 'none', output: { artifact_id: artifactId, embedding_status: 'disabled' },
    }],
  }] }, id, 2);
  assert.equal(asset.media.original, prefix + original);
  assert.equal(verifiedOriginal(asset, 2), prefix + original);
  assert.equal(regionCropSource(asset, 2, sets), prefix + original);
  assert.equal(verifiedOriginal(asset, 1), null);
  assert.equal(verifiedOriginal({ ...asset, lifecycle: 'quarantined' }, 2), null);
  assert.equal(verifiedOriginal({ ...asset, media: { ...asset.media, original } }, 2), null);
  assert.equal(verifiedOriginal({ ...asset, media: { ...asset.media, original: '/connection-runtime/' + 'f'.repeat(32) + original } }, 2), null);
  assert.equal(sets[0]?.regions[0]?.crop, prefix + '/v1/regions/' + regionId + '/crop');
  assert.equal(sets[0]?.regions[0]?.embeddingStatus, 'disabled');
});
