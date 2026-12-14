import type { Facet } from './evidence-model.ts';
const labels: Readonly<Record<string, string>> = { subjects: '主體', appearance: '外觀', clothing: '服裝', actions: '動作', time: '時間', place: '場景', objects: '物件', relationships: '關係', expression: '表情', color_lighting: '色彩與光影', composition: '構圖', style: '風格', text: '文字' };
export const imageDimensions = Object.keys(labels);
export const subjectDimensions = ['appearance', 'clothing', 'actions', 'expression', 'objects'] as const;
export const dimensionLabel = (dimension: string) => Object.hasOwn(labels, dimension) ? labels[dimension] ?? dimension : dimension;
export const facetStateLabel: Readonly<Record<Facet['state'], string>> = { present: '可見', absent: '未見', unknown: '不確定', not_applicable: '不適用' };
export function missingDimensions(facets: readonly Facet[], expected: readonly string[]): string[] {
  const present = new Set(facets.map(f => f.dimension));
  return expected.filter(d => !present.has(d));
}

/** Main inspector only: omit non-observations and empty dimensions.
 * Do not change the stored facet state or tag spelling. */
export function visibleFacets(facets: readonly Facet[]): readonly Facet[] {
  return facets.filter(f => f.state === 'present' && f.tags.some(tag => tag.trim().length > 0));
}

/** The model contract is [left, top, right, bottom] on a 0..1000 grid.
 * Revalidate for display: malformed/legacy boxes must not enter CSS geometry. */
export function subjectPosition(box:readonly number[]|null|undefined):{left:number;top:number;width:number;height:number}|null{
  if(!box||box.length!==4||!box.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=1000))return null;
  const [x1,y1,x2,y2]=box;
  if(x1===undefined||y1===undefined||x2===undefined||y2===undefined||x2<=x1||y2<=y1)return null;
  return {left:x1/10,top:y1/10,width:(x2-x1)/10,height:(y2-y1)/10};
}
