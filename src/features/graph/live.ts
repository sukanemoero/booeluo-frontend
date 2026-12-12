import { array, bool, integer, invalidResponse, record, string, uuid, type JsonClient } from '../../infrastructure/http/client.ts';
import { requireAdminWrite } from '../../infrastructure/http/admin-write.ts';
import { readKnowledgeSpaces } from '../../infrastructure/http/knowledge-catalog.ts';
import { requireSpace } from '../../core/knowledge-spaces.ts';
import { AppError,safeError } from '../../core/errors.ts';
import type { GraphAPI, GraphEdge, GraphNode, Neighborhood } from './contract.ts';
const opt = (v: unknown): string | null => v == null || v === '' ? null : string(v);
function score(v: unknown): number | null { if (v == null) return null; return typeof v === 'number' && Number.isFinite(v) ? v : invalidResponse(); }
export function mapNeighborhood(value: unknown): Neighborhood {
  const r = record(value), center = uuid(r.center), hops = integer(r.hops);
  if (hops !== 1 && hops !== 2) return invalidResponse();
  const nodes: GraphNode[] = array(r.nodes).map(raw => {
    const n = record(raw), kind = string(n.type);
    if (kind !== 'image' && kind !== 'character' && kind !== 'work' && kind !== 'artist' && kind !== 'style' && kind !== 'concept') return invalidResponse();
    return { id: uuid(n.id), kind, assetId: n.asset_id ? uuid(n.asset_id) : null, displayName: opt(n.display_name), anonymous: bool(n.anonymous), status: string(n.status) };
  });
  const ids = new Set(nodes.map(n => n.id));
  const edges: GraphEdge[] = array(r.edges).map(raw => {
    const e = record(raw), origin = string(e.origin), from = uuid(e.from), to = uuid(e.to);
    if (origin !== 'ai' && origin !== 'human' && origin !== 'booru_source') return invalidResponse();
    if (!ids.has(from) || !ids.has(to)) return invalidResponse();
    return { id: uuid(e.id), from, to, origin, relation: string(e.relation), directed: bool(e.directed), status: string(e.status), scoreKind: opt(e.score_kind), rawScore: score(e.raw_score), evidence: array(e.evidence).map(raw => { const x = record(raw); return { relation: string(x.relation), refKind: string(x.ref_kind), refId: string(x.ref_id) }; }) };
  });
  if (nodes.length > 200 || edges.length > 500 || ids.size !== nodes.length || !ids.has(center)) return invalidResponse();
  return { center, hops, nodes, edges, truncated: bool(r.truncated) };
}
export function createLiveGraphAPI(http: JsonClient): GraphAPI {
  return {
    listSpaces:ctx=>readKnowledgeSpaces(http,ctx),
    async rebuildSimilarity(spaceId,k,context) {
      if(!Number.isSafeInteger(k)||k<1||k>50)throw new AppError('validation','K 須介於 1 至 50。');
      await requireAdminWrite(http,context);requireSpace(await readKnowledgeSpaces(http,context),spaceId);
      try {const r=record(await http.post('/v1/graph/similarity/rebuild',{space_id:spaceId,k},context));const edgeCount=integer(r.edge_count);if(edgeCount<0)return invalidResponse();return {kind:'confirmed',value:{generationId:uuid(r.generation_id),edgeCount}};}
      catch(e){if(['acceptance_unknown','unavailable','timeout','offline','canceled','unknown'].includes(safeError(e).code))return {kind:'ambiguous',intentId:spaceId,reconciliationRequired:true};throw e;}
    },
    async getNeighborhood(id, q, context) {
    const safe = uuid(id);
    const result = mapNeighborhood(await http.get('/v1/graph/nodes/' + safe + '/neighborhood', { hops: q.hops, max_nodes: q.maxNodes, max_edges: q.maxEdges, relations: q.relations?.join(',') }, context));
    if (result.center !== safe || result.hops !== q.hops || result.nodes.length > q.maxNodes || result.edges.length > q.maxEdges) return invalidResponse();
    return result;
  } };
}
