/** Display only. Canonical namespaces and tag names remain unchanged. */
const categories = {
  artist: { label: '繪師', tone: 'artist' },
  copyright: { label: '作品', tone: 'copyright' },
  character: { label: '角色', tone: 'character' },
  general: { label: '一般', tone: 'general' },
  circle: { label: '社團', tone: 'circle' },
  faults: { label: '問題', tone: 'faults' },
  meta: { label: '其他屬性', tone: 'meta' },
  booru: { label: 'Booru', tone: 'neutral' },
  untyped: { label: '未分類', tone: 'neutral' },
} as const;
export function tagCategory(namespace: string): { label: string; tone: string } {
  return Object.hasOwn(categories, namespace) ? categories[namespace as keyof typeof categories] : { label: namespace || '未分類', tone: 'neutral' };
}
export type NamespacedTag = Readonly<{ namespace: string; tag: string }>;
export function readableTag(tag: string): string { return tag.replace(/_/g, ' '); }
export function qualifiedTag(tag: NamespacedTag): string { return tag.namespace ? tag.namespace + ':' + tag.tag : tag.tag; }
export function groupNamespacedTags(tags: readonly NamespacedTag[]) {
  const groups = new Map<string, Set<string>>();
  for (const {namespace,tag} of tags) {
    const values = groups.get(namespace) ?? new Set<string>();
    values.add(tag);
    groups.set(namespace, values);
  }
  const order = Object.keys(categories);
  const rank = (namespace: string) => { const i = order.indexOf(namespace); return i < 0 ? order.length : i; };
  return [...groups].map(([namespace, values]) => ({namespace,tags:[...values]})).sort((a,b) => rank(a.namespace)-rank(b.namespace)||a.namespace.localeCompare(b.namespace));
}
