import { array, invalidResponse, record, string, uuid, type JsonClient } from '../../infrastructure/http/client.ts';
import { requireAdminWrite } from '../../infrastructure/http/admin-write.ts';
import { AppError,safeError } from '../../core/errors.ts';
import type { ReviewAPI, ReviewItem, EntityChange } from './contract.ts';
import type { MutationOutcome } from '../../core/contracts.ts';
export function mapReviewItem(value: unknown): ReviewItem {
  const r = record(value), kind = string(r.kind), state = string(r.state);
  if ((kind !== 'entity_merge' && kind !== 'entity_link') || (state !== 'open' && state !== 'approved' && state !== 'rejected')) return invalidResponse();
  return {
    id: uuid(r.id),
    kind,
    state,
    nodeA: r.node_a ? uuid(r.node_a) : '',
    nodeB: r.node_b ? uuid(r.node_b) : '',
    createdAt: string(r.created_at),
    ...(Object.hasOwn(r,'asset_id')?{assetId:r.asset_id?uuid(r.asset_id):null}:{}),
    ...(Object.hasOwn(r,'revision')?{revision:typeof r.revision==='number'&&Number.isSafeInteger(r.revision)&&r.revision>0?r.revision:null}:{}),
    ...(Object.hasOwn(r,'decided_at')?{decidedAt:typeof r.decided_at==='string'&&Number.isFinite(Date.parse(r.decided_at))?r.decided_at:null}:{}),
    ...(typeof r.evidence_version==='string'?{evidenceVersion:r.evidence_version}:{}),
    ...(typeof r.has_unread_evidence==='boolean'?{hasUnreadEvidence:r.has_unread_evidence}:{}),
    payload: record(r.payload),
  };
}
function mapChange(value: unknown): EntityChange { const r = record(value); return { entityId: uuid(r.node_id), changeId: uuid(r.history_id) }; }
async function mutation<T>(id: string, invoke: () => Promise<T>): Promise<MutationOutcome<T>> {
  try { return { kind: 'confirmed', value: await invoke() }; }
  catch (e) { if (['acceptance_unknown','unavailable','timeout','offline','canceled','unknown'].includes(safeError(e).code)) return { kind: 'ambiguous', intentId: id, reconciliationRequired: true }; throw e; }
}
function checkedNote(note:string|undefined):string {
  const text=(note??'').trim();if(new TextEncoder().encode(text).length>512||/[\u0000-\u001f\u007f]/.test(text))throw new AppError('validation','備註須為單行且不超過 512 bytes。');return text;
}
export function createLiveReviewAPI(http: JsonClient): ReviewAPI {
  return {
    async listItems(q, context) {
      const params: Record<string, string | number | undefined> = { state: q.state, limit: q.limit };
      if (q.cursor) params.cursor = q.cursor;
      if (q.kind) params.kind = q.kind;
      if (q.order) params.order = q.order;
      if (q.unread !== undefined) params.unread = String(q.unread);
      return array(record(await http.get('/v1/review/items', params, context)).items).map(mapReviewItem);
    },
    async listItemsPage(q, context) {
      const params: Record<string, string | number | undefined> = { state: q.state, limit: q.limit };
      if (q.cursor) params.cursor = q.cursor;
      if (q.kind) params.kind = q.kind;
      if (q.order) params.order = q.order;
      if (q.unread !== undefined) params.unread = String(q.unread);
      const raw = record(await http.get('/v1/review/items', params, context));
      return {
        items: array(raw.items).map(mapReviewItem),
        next: typeof raw.next === 'string' && raw.next.length > 0 ? raw.next : null,
      };
    },
    async getItem(id, context) {
      const safe = uuid(id);
      const item = mapReviewItem(record(await http.get('/v1/review/items/' + safe, undefined, context)).item);
      if (item.id !== safe) return invalidResponse();
      return item;
    },
    async decide(id, decision, note, context, expectedEvidenceVersion) {
      const safe = uuid(id), message = checkedNote(note);
      if (decision !== 'approve' && decision !== 'reject') throw new AppError('validation', '無效決策。');
      await requireAdminWrite(http, context);
      const body: Record<string, unknown> = { note: message };
      if (expectedEvidenceVersion) body.expected_evidence_version = expectedEvidenceVersion;
      return mutation(safe, async () => {
        const item = mapReviewItem(record(await http.post('/v1/review/items/' + safe + '/' + decision, body, context)).item);
        if (item.id !== safe || item.state !== (decision === 'approve' ? 'approved' : 'rejected')) return invalidResponse();
        return item;
      });
    },
    async mergeEntities(intent, context) { const from=uuid(intent.from), into=uuid(intent.into),note=checkedNote(intent.note);if(from.toLowerCase()===into.toLowerCase())throw new AppError('validation','不能合併同一節點。');await requireAdminWrite(http,context);return mutation(from, async()=>mapChange(await http.post('/v1/review/entities/merge', {from,into,note},context))); },
    async splitEntity(id,intent,context) {const safe=uuid(id),displayName=intent.displayName.trim(),note=checkedNote(intent.note),edgeIds=(intent.edgeIds??[]).map(uuid),aliases=intent.aliases??[];
      if(!displayName||new TextEncoder().encode(displayName).length>256||edgeIds.length>20||aliases.length>20||(!edgeIds.length&&!aliases.length)||new Set(edgeIds).size!==edgeIds.length)throw new AppError('validation','請提供新名稱及有限的關聯／別名。');
      await requireAdminWrite(http,context);return mutation(safe,async()=>mapChange(await http.post('/v1/review/entities/'+safe+'/split',{display_name:displayName,aliases,edge_ids:edgeIds,note},context))); },
  };
}
