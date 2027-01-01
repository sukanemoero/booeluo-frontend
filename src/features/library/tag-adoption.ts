/** Selective AI tag adoption helper (B13).
 * Splits proposed tags into existing, adoptable, and invalid without auto-adopting anything. */
export type TagProposalPartition = Readonly<{
  existing: readonly string[];
  adoptable: readonly string[];
  invalid: readonly string[];
}>;

const CORE_TAG_PATTERN = /^[\p{L}\p{N}_():-]{1,80}$/u;

export function partitionSuggestedTags(
  currentTags: readonly string[],
  suggestedTags: readonly string[],
): TagProposalPartition {
  const currentSet = new Set(currentTags);
  const existing: string[] = [];
  const adoptable: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();

  for (const raw of suggestedTags) {
    const tag = raw.trim();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    if (currentSet.has(tag)) {
      existing.push(tag);
    } else if (!CORE_TAG_PATTERN.test(tag) || /^[-~]|^(?:limit|order|md5):/i.test(tag)) {
      invalid.push(tag);
    } else {
      adoptable.push(tag);
    }
  }
  return Object.freeze({ existing, adoptable, invalid });
}

export function buildAdoptionDelta(
  snapshotVersion: string,
  activeSnapshotVersion: string,
  adoptable: readonly string[],
  checked: ReadonlySet<string>,
): readonly string[] | null {
  if (snapshotVersion !== activeSnapshotVersion) return null;
  return adoptable.filter(tag => checked.has(tag));
}
