import { array, integer, invalidResponse, record, string, uuid, type JsonClient } from '../../infrastructure/http/client.ts';
import type { AtlasAPI, AtlasProjection } from './contract.ts';
import { requireAdminWrite } from '../../infrastructure/http/admin-write.ts';
import { readKnowledgeSpaces } from '../../infrastructure/http/knowledge-catalog.ts';
import { requireSpace } from '../../core/knowledge-spaces.ts';
import { AppError,safeError } from '../../core/errors.ts';
function coordinate(v: unknown): number { return typeof v === 'number' && Number.isFinite(v) ? v : invalidResponse(); }
export function mapProjection(value: unknown): AtlasProjection {
  const r = record(value), status = string(r.status);
  if (status !== 'ready' && status !== 'insufficient_data') return invalidResponse();
  const points = array(r.points).map(raw => { const p = record(raw), revision = integer(p.revision); if (revision < 1) return invalidResponse();
    return { embeddingId: uuid(p.embedding_id), asset: { assetId: uuid(p.asset_id), contentRevision: String(revision), generation: null }, x: coordinate(p.x), y: coordinate(p.y) }; });
  const hiddenPoints = integer(r.hidden_points), minPoints = integer(r.min_points);
  if (hiddenPoints < 0 || minPoints < 1 || (status === 'insufficient_data' && points.length)) return invalidResponse();
  return { id: uuid(r.id), spaceId: string(r.space_id), algorithm: string(r.algorithm), status, hiddenPoints, minPoints, points };
}
export function createLiveAtlasAPI(http: JsonClient): AtlasAPI {
  return {
    listSpaces:ctx=>readKnowledgeSpaces(http,ctx),
    async getProjection(id, context) { const safe = uuid(id); const p = mapProjection(await http.get('/v1/atlas/projections/' + safe, undefined, context)); if (p.id !== safe) return invalidResponse(); return p; },
    async createProjection(intent, context) {
      await requireAdminWrite(http,context);
      const space=requireSpace(await readKnowledgeSpaces(http,context),intent.spaceId);
      if(intent.scopes?.some(s=>!space.scopes.includes(s)))throw new AppError('validation','所選 scope 不在空間目錄內。');
      try { const result = mapProjection(await http.post('/v1/atlas/projections', { space_id: intent.spaceId, ...(intent.scopes?.length ? { scopes: intent.scopes } : {}) }, context)); if (result.spaceId !== intent.spaceId) return { kind: 'ambiguous', intentId: intent.spaceId, reconciliationRequired: true }; return { kind: 'confirmed', value: result }; }
      catch (e) { if (['acceptance_unknown','unavailable','timeout','offline','canceled','unknown'].includes(safeError(e).code)) return { kind: 'ambiguous', intentId: intent.spaceId, reconciliationRequired: true }; throw e; }
    }
  };
}
