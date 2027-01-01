import type { PostRef, AssetRef } from '../../core/contracts.ts';
import type { ContentRatingSummary } from '../../core/content-rating.ts';

/** An authorized, revision-checked read projection, not a media grant. */
export type ViewerImage = Readonly<{
  key: string; title: string; sample: string | null; preview: string | null; original?: string | null;
  rating: ContentRatingSummary | null;
  nativeRating?: 'safe' | 'questionable' | 'explicit' | 'unknown' | null;
  post: PostRef | null; asset: AssetRef | null;
  details: readonly (readonly [string,string])[]; tags: readonly string[];
  caption: string | null; status?: string | null;
  requireRating?: boolean;
}>;
export type ViewerEntry = Readonly<{ key: string; title: string; href: string; post?:PostRef|null; assetId?:string|null; read: (signal: AbortSignal) => Promise<ViewerImage> }>;
export type ViewerPage = Readonly<{ items: readonly ViewerEntry[]; previous: string | null; next: string | null }>;
export type ViewerCollection = ViewerPage & Readonly<{
  label: string;
  loadPage?: (cursor: string, signal: AbortSignal) => Promise<ViewerPage>;
}>;
export type ViewerRatingMode = 'show' | 'conceal_high' | 'conceal_unrated';
export function viewerConcealed(image: Pick<ViewerImage,'rating'|'requireRating'|'nativeRating'>, mode: ViewerRatingMode): boolean {
  if (mode === 'show') return false;
  const ai = image.rating && image.rating.analysisState === 'succeeded' ? image.rating.rating : null;
  const signals = [image.nativeRating ?? null, ai];
  if (signals.some(x => x === 'questionable' || x === 'explicit')) return true;
  if (mode === 'conceal_unrated' || image.requireRating === true) {
    return !signals.some(x => x === 'safe' || x === 'general' || x === 'sensitive');
  }
  return false;
}
/** Stable ordered union, by candidate identity rather than asset or Post ID. */
export function extendViewerPage(existing: ViewerPage, incoming: ViewerPage, direction: -1|1): ViewerPage {
  const seen = new Set(existing.items.map(x => x.key));
  const fresh = incoming.items.filter(x => {
    if (seen.has(x.key)) return false;
    seen.add(x.key); return true;
  });
  return { items: direction === 1 ? [...existing.items,...fresh] : [...fresh,...existing.items],
    previous: direction === -1 ? incoming.previous : existing.previous,
    next: direction === 1 ? incoming.next : existing.next };
}
export function adjacentViewerEntry(items: readonly ViewerEntry[], key: string, direction: -1|1): ViewerEntry | null {
  const index = items.findIndex(item=>item.key===key);
  return index < 0 ? null : items[index+direction] ?? null;
}
export type ReadAssetViewer = (id: string, revision: number, key: string, signal: AbortSignal) => Promise<ViewerImage>;

/** Ordered advertised sources for a selected image only. Collection thumbnails
 * and adjacent preloads must continue to use preview/sample, never original. */
export function viewerMediaPaths(image:Pick<ViewerImage,'original'|'sample'|'preview'>):string[]{
  return Array.from(new Set([image.original,image.sample,image.preview].filter((path):path is string=>!!path)));
}
