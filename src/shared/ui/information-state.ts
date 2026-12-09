/** UI-only preferences. Theme remains the only persisted preference. */
export const informationDensities = ['comfortable', 'compact', 'technical'] as const;
export type InformationDensity = typeof informationDensities[number];
export function parseInformationDensity(value: unknown): InformationDensity {
  return informationDensities.find(item => item === value) ?? 'comfortable';
}

export type DisclosureChoices = ReadonlyMap<string, boolean>;

/** A person's explicit choice takes precedence over changing live defaults. */
export function disclosureOpen(choices: DisclosureChoices, id: string, defaultOpen = false): boolean {
  return choices.get(id) ?? defaultOpen;
}

export function chooseDisclosure(choices: DisclosureChoices, ids: readonly string[], open: boolean): DisclosureChoices {
  const next = new Map(choices);
  for (const id of ids) next.set(id, open);
  return next;
}
