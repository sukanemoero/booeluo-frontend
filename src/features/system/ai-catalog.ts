import { array, bool, invalidResponse, record } from '../../infrastructure/http/client.ts';
import { isUploadPlan, usesAI, type UploadPlanCatalog, type UploadPlanStatus } from '../../core/upload-plans.ts';
/** Only fields explicitly exposed by GET /v1/system/ai are projected. */
export function mapUploadPlanCatalog(value: unknown): UploadPlanCatalog {
  const r = record(value);
  const enabled = bool(r.enabled);
  const plans: UploadPlanStatus[] = [];
  for (const raw of array(r.plans)) {
    const p = record(raw);
    if (!isUploadPlan(p.version)) continue;
    const ai = usesAI(p.version);
    if ((p.ai !== undefined && p.ai !== ai) || plans.some((v) => v.version === p.version)) return invalidResponse();
    const available = bool(p.available) && (!ai || enabled);
    // The backend currently exposes a fixed public plan_unavailable sentence.
    // Future arbitrary error text is not promoted into the UI.
    const safeReasons:Readonly<Record<string,string>>={
      'this plan is not enabled on this server':'this plan is not enabled on this server',
      'required managed worker role is unavailable':'所需 Managed Worker 尚未就緒。',
      'required compatible managed profile is not configured or available':'缺少相容且可用的 Managed Profile。',
      'configured profile is not allowed by current policy':'目前部署政策未允許所選 Profile。',
      'upload batch is already pinned to another configuration or plan':'此批次已固定其他方案或配置。'
    };
    const reason=available?'':!enabled&&ai?'AI disabled':typeof p.reason==='string'&&Object.hasOwn(safeReasons,p.reason)?safeReasons[p.reason]??'後端回報方案不可用':'後端回報方案不可用';
    plans.push(Object.freeze({ version: p.version, ai, available, reason }));
  }
  const defaultPlan = isUploadPlan(r.default_plan) && plans.some((p) => p.version === r.default_plan && p.available) ? r.default_plan : null;
  return Object.freeze({ enabled, defaultPlan, plans: Object.freeze(plans) });
}
