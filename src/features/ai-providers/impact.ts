import type {
  CoreRegistryAPI,
  CoreResource,
  ResourceImpact,
  ResourceImpactAction,
} from '../core-registry/index.ts';

export function matchesImpact(target: CoreResource, data: ResourceImpact | null, action: ResourceImpactAction) {
  return (
    !!data &&
    target.id === data.resourceId &&
    target.generation === data.generation &&
    data.complete &&
    !data.blocked &&
    (action !== 'archive' || data.affected.length === 0)
  );
}

export async function inspectImpact(
  api: CoreRegistryAPI,
  target: CoreResource,
  action: ResourceImpactAction,
  signal: AbortSignal,
) {
  const caps = await api.getCapabilities({ signal });
  if (signal.aborted || !api.getResourceImpact || caps.uxFeatures?.resource_impact_v1 !== true) return null;
  const data = await api.getResourceImpact(target.id, action, undefined, { signal });
  return target.id === data.resourceId && target.generation === data.generation ? data : null;
}

export function impactSummary(data: ResourceImpact) {
  const models = data.affected.filter((row) => row.kind === 'model').length;
  const profiles = data.affected.filter((row) => row.kind === 'profile').length;
  return '影響 ' + models + ' 個模型、' + profiles + ' 個 Profile，合計 ' + data.affected.length + ' 項。';
}
