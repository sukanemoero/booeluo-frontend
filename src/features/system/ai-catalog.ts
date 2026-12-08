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
    const reason = available ? '' : !enabled && ai ? 'AI disabled' : p.reason === 'this plan is not enabled on this server' ? p.reason : 'Backend reports this plan unavailable';
    plans.push(Object.freeze({ version: p.version, ai, available, reason }));
  }
  const defaultPlan = isUploadPlan(r.default_plan) && plans.some((p) => p.version === r.default_plan && p.available) ? r.default_plan : null;
  return Object.freeze({ enabled, defaultPlan, plans: Object.freeze(plans) });
}
