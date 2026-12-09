// Canonical spellings are never translated or normalized for a native query.
export const preferredTagTypes = ['artist', 'copyright', 'character', 'general', 'circle', 'faults', 'meta'] as const;
export type TagGroup = Readonly<{ type: string; tags: readonly string[] }>;
export function groupTags(tags: readonly string[], types: Readonly<Record<string, string>> = {}, filter = ''): TagGroup[] {
  const groups = new Map<string, string[]>();
  const q = filter.trim().toLowerCase().replace(/_/g, ' ');
  for (const tag of new Set(tags)) {
    if (q && !tag.toLowerCase().replace(/_/g, ' ').includes(q)) continue;
    const type = Object.hasOwn(types, tag) && typeof types[tag] === 'string' && types[tag] ? types[tag] : 'untyped';
    const values = groups.get(type) ?? [];
    values.push(tag);
    groups.set(type, values);
  }
  // Unknown types remain distinct; never infer general from missing metadata.
  const priority = (type: string) => { const i = preferredTagTypes.findIndex(t => t === type); return i < 0 ? preferredTagTypes.length : i; };
  return [...groups].map(([type, tags]) => ({ type, tags })).sort((a,b) => priority(a.type) - priority(b.type) || a.type.localeCompare(b.type));
}
export type TagSelection = ReadonlyMap<string, 'include' | 'exclude'>;
// A tag containing query operators is displayable but not a safe literal
// native search term. Do not guess an upstream escaping syntax.
export function literalTag(tag: string): boolean {
  return tag.length > 0 && !/^[-~]/.test(tag) && !/[\s:*?\u0000-\u001f\u007f]/.test(tag) && new TextEncoder().encode(tag).length <= 1023;
}
export function selectedQuery(selection: TagSelection, tags: readonly string[]): string | null {
  const allowed = new Set(tags);
  const terms = [...selection].flatMap(([tag, mode]) => allowed.has(tag) && literalTag(tag) ? [mode === 'exclude' ? `-${tag}` : tag] : []);
  const query = terms.join(' ');
  return terms.length <= 32 && new TextEncoder().encode(query).length <= 1024 ? query : null;
}
export function galleryTagSummary(tags: readonly string[], maximum = 4): string {
  const unique = [...new Set(tags)];
  return unique.length ? unique.slice(0, maximum).map(tag => tag.replace(/_/g, ' ')).join(' · ') + (unique.length > maximum ? ` +${unique.length - maximum}` : '') : '—';
}
