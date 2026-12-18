import type { AssetSummary, Region, RegionSet } from './evidence-model.ts';
import { apiPath } from '../../infrastructure/http/client.ts';

// Limit decoded source size and each canvas backing store. These are display
// limits, not a claim about backend acceptance or uploaded bytes.
export const REGION_CROP_MAX_SOURCE_PIXELS = 64_000_000;
export const REGION_CROP_MAX_SOURCE_SIDE = 16_384;
export const REGION_CROP_THUMB_EDGE = 384;
export const REGION_CROP_EXPANDED_EDGE = 1280;

type SourceDimensions = Pick<RegionSet, 'width' | 'height'>;
type Box = Region['box'];
export type RegionCropPlan = Readonly<Box & { width: number; height: number }>;
const positiveInteger = (v: number | null): v is number =>
  v !== null && Number.isSafeInteger(v) && v > 0;

/** Boxes are already in EXIF-oriented original pixels, not detector pixels. */
export function validRegionGeometry(source: SourceDimensions, box: Box): boolean {
  const { width, height } = source;
  return positiveInteger(width) && positiveInteger(height)
    && width <= REGION_CROP_MAX_SOURCE_SIDE && height <= REGION_CROP_MAX_SOURCE_SIDE
    && width * height <= REGION_CROP_MAX_SOURCE_PIXELS
    && Number.isSafeInteger(box.x) && Number.isSafeInteger(box.y)
    && box.x >= 0 && box.y >= 0 && positiveInteger(box.w) && positiveInteger(box.h)
    && box.x <= width - box.w && box.y <= height - box.h;
}

/** Use only the backend-advertised, verified original of the current asset. */
export function verifiedOriginal(asset: AssetSummary, revision: number | null): string | null {
  if (revision === null || revision !== asset.currentRevision || asset.lifecycle !== 'active'
    || !asset.revisions.some(r => r.revision === revision && r.lifecycle === 'active' && r.storageState === 'stored')) return null;
  const expected = apiPath(`/v1/assets/${asset.id}/media/original`);
  if (asset.media.original !== expected) return null;
  return expected;
}
export function regionCropSource(asset: AssetSummary, revision: number | null, sets: readonly RegionSet[]): string | null {
  return sets.some(set => set.regions.some(region => validRegionGeometry(set, region.box))) ? verifiedOriginal(asset,revision) : null;
}

/** Never guess a transform for a sample, padded derivative or mismatched image. */
export function planRegionCrop(source: SourceDimensions, box: Box, naturalWidth: number, naturalHeight: number, maxEdge: number): RegionCropPlan | null {
  if (!validRegionGeometry(source, box) || source.width !== naturalWidth || source.height !== naturalHeight
    || !positiveInteger(maxEdge) || maxEdge > REGION_CROP_EXPANDED_EDGE) return null;
  const scale = Math.min(1, maxEdge / Math.max(box.w, box.h));
  return { ...box, width: Math.max(1, Math.round(box.w * scale)), height: Math.max(1, Math.round(box.h * scale)) };
}
