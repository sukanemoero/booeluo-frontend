import { AppError } from '../../core/errors.ts';
import { aiBindings, aiItems, aiObject, validAIID, aiID, type AIBinding, type AIConfig, type AIKind, type AIObject, type AIRef } from '../../core/managed-ai.ts';

/** Presentation projections over the gateway's existing credential-free allowlist.
 * Missing or malformed observations remain unknown; these models never grant authority.
 */
export const unknownLabel = '未確認';
export const observedText = (v: unknown): string | null => typeof v === 'string' && v.length > 0 ? v : null;
export const observedCount = (v: unknown): number | null => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null;
export const observedBool = (v: unknown): boolean | null => typeof v === 'boolean' ? v : null;
export const decimalUSD = (v: unknown): string | null => typeof v === 'string' && /^-?\d{1,30}(?:\.\d{1,24})?$/.test(v) ? v : null;
export const display = (v: string | number | null | undefined): string => v == null || v === '' ? unknownLabel : String(v);
export const yesNo = (v: boolean | null | undefined): string => v === true ? '是' : v === false ? '否' : unknownLabel;
export function exactRef(value: unknown): AIRef | null {
  const v = aiObject(value);
  const revision = observedCount(v?.revision);
  return v && typeof v.id === 'string' && aiID.test(v.id) && revision !== null && revision > 0 ? { id: v.id, revision } : null;
}
export const refLabel = (ref: AIRef | null | undefined): string => ref ? ref.id + ' @ r' + ref.revision : unknownLabel;
const binding = (v: unknown): AIBinding | null => typeof v === 'string' && aiBindings.includes(v as AIBinding) ? v as AIBinding : null;
const stringList = (v: unknown): string[] | null => Array.isArray(v) && v.every(x => typeof x === 'string') ? v as string[] : null;
const singular = { connections: 'connection', models: 'model', profiles: 'profile', strategies: 'strategy' } as const;
export const kindLabels: Record<AIKind, string> = { connections: '連線', models: '模型', profiles: '執行設定', strategies: '策略' };
export type Field = readonly [string, string | number | null];
export type ResourceVM = {
  kind: AIKind; ref: AIRef; title: string; summary: string; updatedAt: string | null; fields: Field[];
};
export function resourceVM(kind: AIKind, raw: AIObject): ResourceVM | null {
  const ref = exactRef(raw);
  const d = aiObject(aiObject(raw.definition)?.[singular[kind]]);
  if (!ref || raw.kind !== kind || !validAIID(kind, ref.id) || !d) return null;
  const updatedAt = observedText(raw.updated_at);
  const base: Field[] = [['資源 ID', ref.id], ['Revision', ref.revision], ['更新時間', updatedAt]];
  switch (kind) {
    case 'connections': {
      const target = observedText(d.target), dialect = observedText(d.dialect), auth = observedText(d.auth);
      const url = observedText(d.base_url), billing = observedText(d.billing), account = observedText(d.budget_account_id);
      if (!target || !['openrouter','groq','litellm','ollama','vllm','openai','custom'].includes(target) || !dialect || !['openrouter','openai_compatible'].includes(dialect) || !auth || !['api_key','none'].includes(auth) || !url || !billing || !['reported','estimated','free'].includes(billing) || !account) return null;
      let origin: string;
      try {
        const parsed = new URL(url);
        if (!['http:','https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) return null;
        origin = parsed.origin;
      } catch { return null; }
      return {kind, ref, title: ref.id, summary: [target, dialect, origin, auth === 'none' ? '無需 API Key' : 'API Key（詳情查閱）', account].join(' · '), updatedAt,
        fields: [...base, ['Provider', target], ['API dialect', dialect], ['設定端點', url], ['認證方式', auth], ['計費模式', billing], ['預算帳戶', account], ['連線逾時 ms', observedCount(d.connect_timeout_ms)], ['請求逾時 ms', observedCount(d.request_timeout_ms)], ['請求上限 bytes', observedCount(d.max_request_bytes)], ['回應上限 bytes', observedCount(d.max_response_bytes)]]};
    }
    case 'models': {
      const name = observedText(d.model_name), upstream = observedText(d.model_revision), parent = exactRef(d.connection), bindings = stringList(d.bindings);
      if (!name || !upstream || !parent || !bindings || bindings.length === 0 || bindings.some(x => !binding(x))) return null;
      return {kind, ref, title: name, summary: [ref.id, refLabel(parent), bindings.join(', ')].join(' · '), updatedAt,
        fields: [...base, ['Model ID', name], ['上游模型版本', upstream], ['連線', refLabel(parent)], ['宣告能力（非推論驗證）', bindings.join(', ')]]};
    }
    case 'profiles': {
      const parent = exactRef(d.model), capability = binding(d.binding), routing = stringList(d.routing_only);
      if (!parent || !capability) return null;
      const dimensions = observedCount(d.dimensions), space = observedText(d.vector_space_id);
      const temperature = typeof d.temperature === 'number' && Number.isFinite(d.temperature) ? d.temperature : null;
      return {kind, ref, title: ref.id, summary: [capability, refLabel(parent), space, dimensions === null ? null : dimensions+' 維'].filter(x=>x!==null).join(' · '), updatedAt,
        fields: [...base, ['能力', capability], ['模型（精確版本）', refLabel(parent)], ['向量空間', space], ['維度', dimensions], ['Temperature', temperature], ['Max output tokens', observedCount(d.max_output_tokens)], ['Top N', observedCount(d.top_n)], ['限定上游', routing?.join(', ') || null], ['計價快照', observedText(aiObject(d.prices)?.snapshot)]]};
    }
    case 'strategies': {
      const primary = exactRef(d.primary_profile), capability = binding(d.binding);
      if (!primary || !capability) return null;
      return {kind, ref, title: ref.id, summary: capability+' · 固定主設定 '+refLabel(primary), updatedAt,
        fields: [...base, ['能力', capability], ['Primary Profile', refLabel(primary)], ['策略模式', 'Fixed Primary（不支援 fallback）']]};
    }
  }
}

/** Exact candidate identity; fail closed rather than dropping invalid references when editing. */
export function configFrom(data: AIObject): AIConfig {
  const invalid = (): never => { throw new AppError('unavailable', '配置內容或精確 Revision 不完整，請重新讀取。'); };
  const revision = observedCount(data.revision);
  if (revision === null || !Array.isArray(data.profiles) || !Array.isArray(data.strategies) || !Array.isArray(data.bindings)) return invalid();
  const profiles = data.profiles.map(v => {
    const row = aiObject(v), profile = exactRef(row?.profile), priority = observedCount(row?.priority);
    if (!profile || priority === null || priority > 1000000) return invalid();
    return {profile, priority};
  });
  const strategies = data.strategies.map(v => exactRef(v) ?? invalid());
  const bindings = data.bindings.map(v => {
    const row = aiObject(v), capability = binding(row?.capability);
    if (!row || !capability || typeof row.auto_first_eligible !== 'boolean') return invalid();
    const p = exactRef(row.default_profile), s = exactRef(row.default_strategy);
    if ((row.default_profile != null && !p) || (row.default_strategy != null && !s) || (p && s)) return invalid();
    return {capability, auto_first_eligible: row.auto_first_eligible, ...(p ? {default_profile:p} : {}), ...(s ? {default_strategy:s} : {})};
  });
  if (new Set(profiles.map(x=>x.profile.id)).size !== profiles.length || new Set(strategies.map(x=>x.id)).size !== strategies.length || new Set(bindings.map(x=>x.capability)).size !== bindings.length) return invalid();
  return {revision, profiles, strategies, bindings};
}
export function configurationVM(data: unknown): AIConfig | null {
  const raw = aiObject(data);
  if (!raw) return null;
  try { return configFrom(raw); } catch { return null; }
}
export function bindingLabel(b: AIConfig['bindings'][number]): string {
  const explicit = b.default_profile ? 'Profile '+refLabel(b.default_profile) : b.default_strategy ? 'Strategy '+refLabel(b.default_strategy) : '未指定預設';
  return explicit + (b.auto_first_eligible ? ' · Auto First Eligible 開啟' : ' · Auto First Eligible 關閉');
}
export type ConfigChange = {group: string; id: string; before: string | null; after: string | null};
export function configurationChanges(active: AIConfig, draft: AIConfig): ConfigChange[] {
  const pairs = (group: string, before: Map<string,string>, after: Map<string,string>): ConfigChange[] =>
    [...new Set([...before.keys(), ...after.keys()])].sort().flatMap(id => {
      const a = before.get(id) ?? null, b = after.get(id) ?? null;
      return a === b ? [] : [{group,id,before:a,after:b}];
    });
  const profiles = (c: AIConfig) => new Map(c.profiles.map(p=>[p.profile.id, refLabel(p.profile)+' · Priority '+p.priority]));
  const strategies = (c: AIConfig) => new Map(c.strategies.map(s=>[s.id,refLabel(s)]));
  const bindings = (c: AIConfig) => new Map(c.bindings.map(b=>[b.capability,bindingLabel(b)]));
  return [...pairs('Profile',profiles(active),profiles(draft)),...pairs('Strategy',strategies(active),strategies(draft)),...pairs('Binding',bindings(active),bindings(draft))];
}
export function activeVM(raw: AIObject) {
  return {configuration: configurationVM(raw.configuration), draftRevision: observedCount(raw.draft_revision), runtimeVerified: observedBool(raw.runtime_verified), observations: Array.isArray(raw.observations) ? aiItems(raw.observations).map(roleVM) : null};
}
export function roleVM(raw: AIObject) {
  const clients = aiObject(raw.clients);
  return {role:observedText(raw.role), instance:observedText(raw.instance_id), revision:observedCount(raw.observed_revision), seenAt:observedText(raw.seen_at),
    clients:clients ? {entries:observedCount(clients.entries), inUse:observedCount(clients.in_use), idle:observedCount(clients.idle), initializing:observedCount(clients.initializing), waiters:observedCount(clients.waiters), closing:observedCount(clients.closing), maxEntries:observedCount(clients.max_entries), maxWaiters:observedCount(clients.max_waiters)} : null};
}
export type RoleVM = ReturnType<typeof roleVM>;
export function readinessVM(raw: AIObject) {
  return {enabled:observedBool(raw.enabled), generatedAt:observedText(raw.generated_at), defaultPlan:observedText(raw.default_plan), capabilities:aiItems(raw.capabilities).map(c=>({
    capability:observedText(c.capability), configured:observedBool(c.configured), ready:observedBool(c.ready), profile:observedText(c.profile_id), model:observedText(c.model), connection:observedText(c.connection), code:observedText(c.blocked_code), reason:observedText(c.blocked_reason)
  }))};
}
export function budgetVM(raw: AIObject) {
  return {account:observedText(raw.account), available:observedBool(raw.available), cap:decimalUSD(raw.cap_usd), settled:decimalUSD(raw.settled_usd), reserved:decimalUSD(raw.reserved_usd), unresolved:decimalUSD(raw.unresolved_usd), remaining:decimalUSD(raw.remaining_usd), attempts:observedCount(raw.attempts), maxAttempts:observedCount(raw.max_attempts), open:observedCount(raw.open_reservations), unknown:observedCount(raw.unknown_reservations), reason:observedText(raw.blocked_reason)};
}
export function testVM(raw: AIObject) {
  return {id:observedCount(raw.test_id), resourceType:observedText(raw.resource_type), resource:exactRef(raw.resource), connection:exactRef(raw.connection), generation:observedCount(raw.credential_generation), mode:observedText(raw.mode), discovery:observedBool(raw.discovery), external:observedBool(raw.allow_external), billable:observedBool(raw.allow_billable), profile:exactRef(raw.test_profile), fixture:observedText(raw.fixture_id), status:observedText(raw.status), stale:observedBool(raw.stale), code:observedText(raw.code), model:observedText(raw.observed_model), created:observedText(raw.created_at), started:observedText(raw.started_at), finished:observedText(raw.finished_at), duration:observedCount(raw.duration_ms), estimated:decimalUSD(raw.estimated_usd), actual:decimalUSD(raw.cost_usd), costStatus:observedText(raw.cost_status), settlement:observedText(raw.settlement)};
}
