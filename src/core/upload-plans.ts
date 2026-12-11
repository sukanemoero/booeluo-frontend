/** Reviewed permanent-storage plans that retain the upload security gate.
 * An unknown backend plan is never accepted just because it is advertised. */
export const uploadPlanVersions = Object.freeze(['p1-storage-v2', 'p2-semantic-v3', 'p2-semantic-v4', 'p2-semantic-v5', 'p2-semantic-v6'] as const);
export type UploadPlan = typeof uploadPlanVersions[number];
export const storagePlan: UploadPlan = 'p1-storage-v2';
export function isUploadPlan(value: unknown): value is UploadPlan {
  return typeof value === 'string' && uploadPlanVersions.some((plan) => plan === value);
}
export function usesAI(plan: UploadPlan): boolean { return plan !== storagePlan; }
export type UploadPlanStatus = Readonly<{ version: UploadPlan; ai: boolean; available: boolean; reason: string }>;
export type UploadPlanCatalog = Readonly<{ enabled: boolean; defaultPlan: UploadPlan | null; plans: readonly UploadPlanStatus[] }>;
/** A missing catalog must never silently opt the user into a provider plan.
 * Storage can still be attempted; final admission is always the backend's. */
export function planSelectable(catalog: UploadPlanCatalog | null, plan: UploadPlan, analysisEnabled: boolean): boolean {
  if (usesAI(plan) && (!analysisEnabled || !catalog?.enabled)) return false;
  if (!catalog) return plan === storagePlan;
  return catalog.plans.some((entry) => entry.version === plan && entry.available);
}
export function preferredUploadPlan(catalog: UploadPlanCatalog | null, analysisEnabled: boolean): UploadPlan {
  const preferred = catalog?.defaultPlan;
  if (preferred && planSelectable(catalog, preferred, analysisEnabled)) return preferred;
  if (planSelectable(catalog, storagePlan, analysisEnabled)) return storagePlan;
  return uploadPlanVersions.find((plan) => planSelectable(catalog, plan, analysisEnabled)) ?? storagePlan;
}
