import { array, invalidResponse, record, string, uuid, type JsonClient } from '../../infrastructure/http/client.ts';
import { safeError } from '../../core/errors.ts';
import type { ReviewAPI, ReviewItem, EntityChange } from './contract.ts';
import type { MutationOutcome } from '../../core/contracts.ts';
export function mapReviewItem(value: unknown): ReviewItem {
  const r = record(value), kind = string(r.kind), state = string(r.state);
  if ((kind !== 'entity_merge' && kind !== 'entity_link') || (state !== 'open' && state !== 'approved' && state !== 'rejected')) return invalidResponse();
  return { id: uuid(r.id), kind, state, nodeA: r.node_a ? uuid(r.node_a) : '', nodeB: r.node_b ? uuid(r.node_b) : '', createdAt: string(r.created_at), payload: record(r.payload) };
}
function mapChange(value: unknown): EntityChange { const r = record(value); return { entityId: uuid(r.node_id), changeId: uuid(r.history_id) }; }
async function mutation<T>(id: string, invoke: () => Promise<T>): Promise<MutationOutcome<T>> {
  try { return { kind: 'confirmed', value: await invoke() }; }
  catch (e) { if (['acceptance_unknown','unavailable','timeout','offline','canceled','unknown'].includes(safeError(e).code)) return { kind: 'ambiguous', intentId: id, reconciliationRequired: true }; throw e; }
}
export function createLiveReviewAPI(http: JsonClient): ReviewAPI {
  return {
    async listItems(q, context) { return array(record(await http.get('/v1/review/items', {state:q.state,limit:q.limit}, context)).items).map(mapReviewItem); },
    decide(id, decision, note, context) { const safe=uuid(id); return mutation(safe, async()=>{ const item=mapReviewItem(record(await http.post('/v1/review/items/'+safe+'/'+decision, {note:note??''}, context)).item); if(item.id!==safe||item.state!==(decision==='approve'?'approved':'rejected'))return invalidResponse(); return item; }); },
    mergeEntities(intent, context) { const from=uuid(intent.from), into=uuid(intent.into); return mutation(from, async()=>mapChange(await http.post('/v1/review/entities/merge', {from,into,note:intent.note??''},context))); },
    splitEntity(id,intent,context) { const safe=uuid(id);return mutation(safe,async()=>mapChange(await http.post('/v1/review/entities/'+safe+'/split',{display_name:intent.displayName,aliases:intent.aliases??[],edge_ids:(intent.edgeIds??[]).map(uuid),note:intent.note??''},context))); },
  };
}
