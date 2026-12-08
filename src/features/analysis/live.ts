import type { PostRef, RequestContext } from '../../core/contracts.ts';
import { AppError } from '../../core/errors.ts';
import type { HttpClient } from '../../infrastructure/http/client.ts';
import { array, integer, invalidResponse, record, string, uuid } from '../../infrastructure/http/client.ts';
export type Evidence = Readonly<{ id: string; kind: string; source: string; sourceRef: string; text: string; lifecycle: string; score: number | null; scoreKind: string }>;
export type LiveEvidence = Readonly<{ assetId: string | null; revision: number | null; observations: readonly Evidence[]; snapshot: { id: string; version: number; policy: string } | null }>;
export interface LiveAnalysisRead { read(ref: PostRef, context?: RequestContext): Promise<LiveEvidence> }
export function mapEvidence(raw: unknown, assetId: string, revision: number): readonly Evidence[] {
  return array(record(raw).observations ?? []).map((v) => {
    const o = record(v); if (uuid(o.asset_id) !== assetId || integer(o.revision) !== revision) return invalidResponse();
    const value = record(o.value); const kind = string(o.kind);
    const candidates = [value.text, value.tag, value.label, value.caption, value.name];
    const text = candidates.find((v): v is string => typeof v === 'string') ?? '結構化證據（詳見 Backend）';
    return { id: uuid(o.id), kind, source: string(o.source_kind), sourceRef: string(o.source_ref), text: text.slice(0,2000), lifecycle: string(o.lifecycle), score: typeof o.raw_score === 'number' && Number.isFinite(o.raw_score) ? o.raw_score : null, scoreKind: typeof o.score_kind === 'string' ? o.score_kind : '' };
  });
}
export function createLiveAnalysisRead(http: HttpClient): LiveAnalysisRead {
  return { async read(ref, ctx) {
    if (!/^[1-9][0-9]{0,15}$/.test(ref.postId) || !Number.isSafeInteger(Number(ref.postId))) throw new AppError('validation','圖片 ID 無效。');
    const p = record(await http.get(`/v1/booru/posts/${ref.postId}`, undefined, ctx));
    if (string(p.instance_id) !== ref.instanceId || String(integer(p.id)) !== ref.postId) throw new AppError('not_found','圖片識別不一致。');
    if (p.processing == null) return { assetId: null, revision: null, observations: [], snapshot: null };
    const link = record(p.processing); const assetId = uuid(link.asset_id); const revision = integer(link.revision);
    const observations = mapEvidence(await http.get(`/v1/assets/${assetId}/observations`, { revision, limit: 100 }, ctx), assetId, revision);
    let snapshot: LiveEvidence['snapshot'] = null;
    try {
      const s = record(await http.get(`/v1/assets/${assetId}/snapshot`, { revision }, ctx));
      if (uuid(s.asset_id) !== assetId || integer(s.revision) !== revision) return invalidResponse();
      snapshot = { id: uuid(s.id), version: integer(s.version), policy: string(s.policy_version) };
    } catch(e) { if (!(e instanceof AppError && e.code === 'not_found')) throw e; }
    return { assetId, revision, observations, snapshot };
  } };
}
