/** Read-only evidence tags. Never imply a Booru write or a search capability. */
export function TagChips({ tags, empty = '未提供', raw = false }: { tags: readonly string[]; empty?: string; raw?: boolean }) {
  return tags.length ? <ul className="inspector-chips">{[...new Set(tags)].map(tag => <li key={tag} className="inspector-chip" title={tag}>{raw ? tag : tag.replace(/_/g, ' ')}</li>)}</ul> : <span className="muted small">{empty}</span>;
}
