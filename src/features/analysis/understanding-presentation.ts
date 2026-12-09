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
