/** Strict allowlist matching pinned Core OpenAPI 1.1.0 (f73a7716c902).
 * Only public readiness/capabilities and Bearer-supported registry read routes
 * are forwarded to Core. Core BrowserSession+CSRF-only writes fail closed with 501. */
export type CoreRoute = Readonly<{
  access: 'public' | 'core-read' | 'core-use' | 'core-write';
  operation: 'capabilities' | 'readiness' | 'list-resources' | 'get-resource' | 'list-revisions' | 'get-revision' | 'get-dependencies' | 'get-resolution' | 'get-snapshot' | 'get-post-original' | 'create-ingestion';
  requiredScope: 'core.registry.read' | 'core.registry.use' | 'core.library.read' | 'core.uploads.write' | null;
}>;
export type CoreRouteDecision =
  | Readonly<{ kind: 'allow'; route: CoreRoute }>
  | Readonly<{ kind: 'unsupported-bearer-write'; code: 'core_bearer_write_not_supported' }>
  | Readonly<{ kind: 'deny' }>;

const resourceId = '[1-9][0-9]{0,18}';
const resourcePath = new RegExp(`^/core/v1/resources/${resourceId}$`);
const revisionsPath = new RegExp(`^/core/v1/resources/${resourceId}/revisions$`);
const revisionDetailPath = new RegExp(`^/core/v1/resources/${resourceId}/revisions/${resourceId}$`);
const dependenciesPath = new RegExp(`^/core/v1/resources/${resourceId}/dependencies$`);
const resolutionPath = new RegExp(`^/core/v1/resources/${resourceId}/resolution$`);
const snapshotPath = new RegExp(`^/core/v1/resources/${resourceId}/snapshot$`);
const activationPath = new RegExp(`^/core/v1/resources/${resourceId}/activation$`);
const postOriginalPath = new RegExp(`^/core/v1/posts/${resourceId}/original$`);

export function classifyCoreRoute(method: string, pathname: string): CoreRouteDecision {
  if (method === 'GET' || method === 'HEAD') {
    if (pathname === '/core/v1/capabilities') return { kind: 'allow', route: { access: 'public', operation: 'capabilities', requiredScope: null } };
    if (pathname === '/core/v1/readiness') return { kind: 'allow', route: { access: 'public', operation: 'readiness', requiredScope: null } };
    if (pathname === '/core/v1/resources') return { kind: 'allow', route: { access: 'core-read', operation: 'list-resources', requiredScope: 'core.registry.read' } };
    if (resourcePath.test(pathname)) return { kind: 'allow', route: { access: 'core-read', operation: 'get-resource', requiredScope: 'core.registry.read' } };
    if (revisionsPath.test(pathname)) return { kind: 'allow', route: { access: 'core-read', operation: 'list-revisions', requiredScope: 'core.registry.read' } };
    if (revisionDetailPath.test(pathname)) return { kind: 'allow', route: { access: 'core-read', operation: 'get-revision', requiredScope: 'core.registry.read' } };
    if (dependenciesPath.test(pathname)) return { kind: 'allow', route: { access: 'core-read', operation: 'get-dependencies', requiredScope: 'core.registry.read' } };
    if (resolutionPath.test(pathname)) return { kind: 'allow', route: { access: 'core-use', operation: 'get-resolution', requiredScope: 'core.registry.use' } };
    if (snapshotPath.test(pathname)) return { kind: 'allow', route: { access: 'core-use', operation: 'get-snapshot', requiredScope: 'core.registry.use' } };
    if (postOriginalPath.test(pathname)) return { kind: 'allow', route: { access: 'core-read', operation: 'get-post-original', requiredScope: 'core.library.read' } };
    return { kind: 'deny' };
  }
  if (method === 'POST') {
    if (pathname === '/core/v1/ingestions') {
      return { kind: 'allow', route: { access: 'core-write', operation: 'create-ingestion', requiredScope: 'core.uploads.write' } };
    }
    // Core Registry CRUD writes remain Phase B (BrowserSession + CSRF only).
    if (pathname === '/core/v1/resources' || revisionsPath.test(pathname) || activationPath.test(pathname)) {
      return { kind: 'unsupported-bearer-write', code: 'core_bearer_write_not_supported' };
    }
  }
  return { kind: 'deny' };
}

export function validateCoreQuery(route: CoreRoute, query: string): boolean {
  if (!query) return true;
  const params = new URLSearchParams(query);
  for (const key of params.keys()) {
    if (params.getAll(key).length !== 1) return false;
  }
  if (route.operation === 'list-resources') {
    for (const [key, value] of params.entries()) {
      if (key === 'kind') {
        if (!['provider', 'model', 'profile', 'strategy'].includes(value)) return false;
      } else if (key === 'state') {
        if (!['draft', 'active', 'archived'].includes(value)) return false;
      } else if (key === 'after') {
        if (!/^[0-9]{1,19}$/.test(value)) return false;
      } else if (key === 'q') {
        if (value.length < 1 || value.length > 120 || /[\u0000-\u001f\u007f]/.test(value)) return false;
      } else {
        return false;
      }
    }
    return true;
  }
  if (route.operation === 'list-revisions') {
    const keys = [...params.keys()];
    return keys.every(k => k === 'after') && /^[0-9]{1,19}$/.test(params.get('after') ?? '');
  }
  if (route.operation === 'get-dependencies') {
    const keys = [...params.keys()];
    return keys.every(k => k === 'revision_id') && /^[1-9][0-9]{0,18}$/.test(params.get('revision_id') ?? '');
  }
  return false;
}
