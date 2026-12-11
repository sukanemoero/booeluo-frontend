import { array, integer, invalidResponse, record, string, uuid } from '../../infrastructure/http/client.ts';
import { readContentRating, readRatingTagEvidence, type ContentRatingSummary, type RatingTagEvidence } from '../../core/content-rating.ts';
import { mapUnderstanding, num, text, words } from './evidence-model.ts';
import type { Understanding } from './evidence-model.ts';

export type Provenance = Readonly<{ observationId: string; sourceKind: string; sourceRef: string }>;
export type Caption = Provenance & Readonly<{ text: string }>;
export type Classification = Provenance & Readonly<{ domain: string | null; medium: string | null; subjects: readonly string[]; composition: string | null; understanding: Understanding | null }>;
export type TagEvidence = Provenance & Readonly<{ scoreKind: string | null; rawScore: number | null; independent: boolean | null; passes: boolean | null; ratingEvidence?: RatingTagEvidence }>;
export type SnapshotTag = Readonly<{ tag: string; namespace: string; state: string; evidence: readonly TagEvidence[] }>;
export type EntityMention = Readonly<{ type: string; namespace: string; name: string | null; anonymousKey: string | null; state: string; nodeId: string | null; observationIds: readonly string[]; ambiguous: readonly string[] }>;
export type SnapshotContent = Readonly<{ caption: Caption | null; classifications: readonly Classification[] | null; tags: readonly SnapshotTag[] | null; candidates: readonly SnapshotTag[] | null; suppressed: readonly SnapshotTag[] | null; entities: readonly EntityMention[] | null; nsfw?: ContentRatingSummary }>;
export type Snapshot = Readonly<{ id: string; version: number; policy: string; observationIds: readonly string[]; content: SnapshotContent | null }>;
const ids = (value: unknown) => value == null ? [] : array(value).map(uuid);
const flag = (value: unknown) => typeof value === 'boolean' ? value : null;
const optionalList = <T,>(value: unknown, map: (value: unknown) => T): T[] | null => value == null ? null : array(value).map(map);
function provenance(raw: Record<string, unknown>): Provenance {
  return { observationId: uuid(raw.observation_id), sourceKind: string(raw.source_kind), sourceRef: string(raw.source_ref) };
}
function tag(raw: unknown): SnapshotTag {
  const t = record(raw);
  return { tag: string(t.tag), namespace: string(t.namespace), state: string(t.state), evidence: optionalList(t.evidence, v => {
    const e = record(v);
    const ratingEvidence = e.source_kind==='model'&&e.independent===true&&e.score_kind==='none'&&e.raw_score==null ? readRatingTagEvidence(e,e.category) : null;
    return { ...provenance(e), scoreKind: text(e.score_kind), rawScore: num(e.raw_score), independent: flag(e.independent), passes: flag(e.passes), ...(ratingEvidence?{ratingEvidence}:{}) };
  }) ?? [] };
}
function classification(raw: unknown): Classification {
  const c = record(raw), value = record(c.value);
  return { ...provenance(c), domain: text(value.domain), medium: text(value.medium), subjects: words(value.subjects), composition: text(value.composition), understanding: mapUnderstanding(value) };
}
function entity(raw: unknown): EntityMention {
  const e = record(raw), ref = record(e.ref);
  return { type: string(ref.entity_type), namespace: string(ref.namespace), name: text(ref.name), anonymousKey: text(ref.anonymous_key), state: string(e.state), nodeId: e.node_id == null ? null : uuid(e.node_id), observationIds: ids(e.observation_ids), ambiguous: ids(e.ambiguous) };
}
export function mapSnapshotContent(raw: unknown): SnapshotContent | null {
  if (raw == null) return null;
  const s = record(raw), caption = s.caption == null ? null : record(s.caption);
  const nsfw = readContentRating(s);
  return { caption: caption ? { ...provenance(caption), text: string(caption.text).slice(0, 2000) } : null,
    classifications: optionalList(s.classifications, classification), tags: optionalList(s.tags, tag), candidates: optionalList(s.tag_candidates, tag), suppressed: optionalList(s.suppressed_tags, tag), entities: optionalList(s.entities, entity), ...(nsfw?{nsfw}:{}) };
}
/** Read the immutable revision-bound snapshot, not an arbitrary latest observation. */
export function mapSnapshot(raw: unknown, assetId: string, revision: number): Snapshot {
  const s = record(raw);
  if (uuid(s.asset_id) !== assetId || integer(s.revision) !== revision) return invalidResponse();
  return { id: uuid(s.id), version: integer(s.version), policy: string(s.policy_version), observationIds: ids(s.observation_ids), content: mapSnapshotContent(s.content) };
}
