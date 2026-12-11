/** Explicitly reviewed refresh plans, shared by the browser and Gateway.
 * The server still authorizes the revision, provider, budget and transfer. */
export const refreshPlans = Object.freeze(['p2-semantic-v3-refresh', 'p2-semantic-v4-refresh', 'p2-semantic-v5-refresh', 'p2-content-rating-refresh-v2'] as const);
export type RefreshPlan = typeof refreshPlans[number];
export function isRefreshPlan(value: unknown): value is RefreshPlan {
  return refreshPlans.some(plan => plan === value);
}
