/** Strict allowlist matching Booeluo Core integrated application plane APIs.
 * Supports Bearer-authenticated registry reads/writes, online ACL & directory
 * endpoints, Core Library/Posts/Tags/Ingestions/Me, and Admin account/group APIs. */
export type CoreRoute = Readonly<{
  access: 'public' | 'core-read' | 'core-use' | 'core-write';
  operation:
    | 'capabilities'
    | 'readiness'
    | 'me'
    | 'get-analysis-profile'
    | 'set-analysis-profile'
    | 'get-search-profile'
    | 'set-search-profile'
    | 'get-preferences'
    | 'set-preferences'
    | 'build-info'
    | 'list-principals'
    | 'list-resources'
    | 'get-resource'
    | 'update-resource'
    | 'create-resource'
    | 'list-revisions'
    | 'get-revision'
    | 'create-revision'
    | 'activate-resource'
    | 'archive-resource'
    | 'pause-resource'
    | 'get-impact'
    | 'get-dependencies'
    | 'get-resolution'
    | 'get-snapshot'
    | 'get-permissions'
    | 'get-effective-permissions'
    | 'patch-permissions'
    | 'list-posts'
    | 'get-post'
    | 'get-post-preview'
    | 'get-post-original'
    | 'add-post-tags'
    | 'set-post-favorite'
    | 'soft-delete-post'
    | 'list-tags'
    | 'list-pools'
    | 'get-pool'
    | 'create-pool'
    | 'update-pool'
    | 'list-smart-collections'
    | 'get-smart-collection'
    | 'create-smart-collection'
    | 'update-smart-collection'
    | 'list-trash'
    | 'restore-trash'
    | 'list-ingestions'
    | 'get-ingestion'
    | 'create-ingestion'
    | 'admin-accounts'
    | 'admin-groups';
  requiredScope:
    | 'core.registry.read'
    | 'core.registry.use'
    | 'core.registry.write'
    | 'core.library.read'
    | 'core.library.write'
    | 'core.uploads.write'
    | 'core.accounts.admin'
    | null;
}>;
export type CoreRouteDecision =
  | Readonly<{ kind: 'allow'; route: CoreRoute }>
  | Readonly<{ kind: 'unsupported-bearer-write'; code: 'core_bearer_write_not_supported' }>
  | Readonly<{ kind: 'deny' }>;

const resourceId = '[1-9][0-9]{0,18}';
const userId = '[1-9][0-9]{0,10}';
const uuidPath = '[0-9a-fA-F-]{8,64}';
const resourcePath = new RegExp(`^/core/v1/resources/${resourceId}$`);
const revisionsPath = new RegExp(`^/core/v1/resources/${resourceId}/revisions$`);
const revisionDetailPath = new RegExp(`^/core/v1/resources/${resourceId}/revisions/${resourceId}$`);
const dependenciesPath = new RegExp(`^/core/v1/resources/${resourceId}/dependencies$`);
const impactPath = new RegExp(`^/core/v1/resources/${resourceId}/impact$`);
const resolutionPath = new RegExp(`^/core/v1/resources/${resourceId}/resolution$`);
const snapshotPath = new RegExp(`^/core/v1/resources/${resourceId}/snapshot$`);
const activationPath = new RegExp(`^/core/v1/resources/${resourceId}/activation$`);
const archivePath = new RegExp(`^/core/v1/resources/${resourceId}/archive$`);
const pauseStatePath = new RegExp(`^/core/v1/resources/${resourceId}/pause-state$`);
const permissionsPath = new RegExp(`^/core/v1/resources/${resourceId}/permissions$`);
const effectivePermissionsPath = new RegExp(`^/core/v1/resources/${resourceId}/effective-permissions$`);
const postPath = new RegExp(`^/core/v1/posts/${resourceId}$`);
const postPreviewPath = new RegExp(`^/core/v1/posts/${resourceId}/preview$`);
const postOriginalPath = new RegExp(`^/core/v1/posts/${resourceId}/original$`);
const postAddTagsPath = new RegExp(`^/core/v1/posts/${resourceId}/tags/additive$`);
const postFavoritePath = new RegExp(`^/core/v1/posts/${resourceId}/favorite$`);
const postSoftDeletePath = new RegExp(`^/core/v1/posts/${resourceId}/soft-delete$`);
const poolPath = new RegExp(`^/core/v1/pools/${resourceId}$`);
const smartCollectionPath = new RegExp(`^/core/v1/smart-collections/${resourceId}$`);
const trashRestorePath = new RegExp(`^/core/v1/trash/${resourceId}/restore$`);
const ingestionDetailPath = new RegExp(`^/core/v1/ingestions/${uuidPath}$`);
const adminAccountActionPath = new RegExp(`^/core/v1/admin/accounts/${userId}/(?:suspend|reactivate)$`);
const adminGroupMembersPath = new RegExp(`^/core/v1/admin/groups/${resourceId}/members$`);
const adminGroupMemberPath = new RegExp(`^/core/v1/admin/groups/${resourceId}/members/${userId}$`);

export function classifyCoreRoute(method: string, pathname: string): CoreRouteDecision {
  if (method === 'GET' || method === 'HEAD') {
    if (pathname === '/core/v1/me/analysis-profile') return {kind:'allow',route:{access:'core-use',operation:'get-analysis-profile',requiredScope:'core.registry.use'}};
    if (pathname === '/core/v1/me/search-profile') return {kind:'allow',route:{access:'core-use',operation:'get-search-profile',requiredScope:'core.registry.use'}};
    if (pathname === '/core/v1/me/preferences') return {kind:'allow',route:{access:'core-read',operation:'get-preferences',requiredScope:'core.library.read'}};
    if (pathname === '/core/v1/build-info') return { kind: 'allow', route: { access: 'core-read', operation: 'build-info', requiredScope: 'core.library.read' } };
    if (pathname === '/core/v1/capabilities') return { kind: 'allow', route: { access: 'public', operation: 'capabilities', requiredScope: null } };
    if (pathname === '/core/v1/readiness') return { kind: 'allow', route: { access: 'public', operation: 'readiness', requiredScope: null } };
    if (pathname === '/core/v1/me') return { kind: 'allow', route: { access: 'core-read', operation: 'me', requiredScope: 'core.library.read' } };
    if (pathname === '/core/v1/principals') return { kind: 'allow', route: { access: 'core-read', operation: 'list-principals', requiredScope: 'core.registry.read' } };
    if (pathname === '/core/v1/resources') return { kind: 'allow', route: { access: 'core-read', operation: 'list-resources', requiredScope: 'core.registry.read' } };
    if (resourcePath.test(pathname)) return { kind: 'allow', route: { access: 'core-read', operation: 'get-resource', requiredScope: 'core.registry.read' } };
    if (revisionsPath.test(pathname)) return { kind: 'allow', route: { access: 'core-read', operation: 'list-revisions', requiredScope: 'core.registry.read' } };
    if (revisionDetailPath.test(pathname)) return { kind: 'allow', route: { access: 'core-read', operation: 'get-revision', requiredScope: 'core.registry.read' } };
    if (dependenciesPath.test(pathname)) return { kind: 'allow', route: { access: 'core-read', operation: 'get-dependencies', requiredScope: 'core.registry.read' } };
    if (impactPath.test(pathname)) return { kind: 'allow', route: { access: 'core-read', operation: 'get-impact', requiredScope: 'core.registry.read' } };
    if (resolutionPath.test(pathname)) return { kind: 'allow', route: { access: 'core-use', operation: 'get-resolution', requiredScope: 'core.registry.use' } };
    if (snapshotPath.test(pathname)) return { kind: 'allow', route: { access: 'core-use', operation: 'get-snapshot', requiredScope: 'core.registry.use' } };
    if (permissionsPath.test(pathname)) return { kind: 'allow', route: { access: 'core-read', operation: 'get-permissions', requiredScope: 'core.registry.read' } };
    if (effectivePermissionsPath.test(pathname)) return { kind: 'allow', route: { access: 'core-read', operation: 'get-effective-permissions', requiredScope: 'core.registry.read' } };
    if (pathname === '/core/v1/posts') return { kind: 'allow', route: { access: 'core-read', operation: 'list-posts', requiredScope: 'core.library.read' } };
    if (postPath.test(pathname)) return { kind: 'allow', route: { access: 'core-read', operation: 'get-post', requiredScope: 'core.library.read' } };
    if (postPreviewPath.test(pathname)) return { kind: 'allow', route: { access: 'core-read', operation: 'get-post-preview', requiredScope: 'core.library.read' } };
    if (postOriginalPath.test(pathname)) return { kind: 'allow', route: { access: 'core-read', operation: 'get-post-original', requiredScope: 'core.library.read' } };
    if (pathname === '/core/v1/tags') return { kind: 'allow', route: { access: 'core-read', operation: 'list-tags', requiredScope: 'core.library.read' } };
    if (pathname === '/core/v1/pools') return { kind: 'allow', route: { access: 'core-read', operation: 'list-pools', requiredScope: 'core.library.read' } };
    if (poolPath.test(pathname)) return { kind: 'allow', route: { access: 'core-read', operation: 'get-pool', requiredScope: 'core.library.read' } };
    if (pathname === '/core/v1/smart-collections') return { kind: 'allow', route: { access: 'core-read', operation: 'list-smart-collections', requiredScope: 'core.library.read' } };
    if (smartCollectionPath.test(pathname)) return { kind: 'allow', route: { access: 'core-read', operation: 'get-smart-collection', requiredScope: 'core.library.read' } };
    if (pathname === '/core/v1/trash') return { kind: 'allow', route: { access: 'core-read', operation: 'list-trash', requiredScope: 'core.library.read' } };
    if (pathname === '/core/v1/ingestions') return { kind: 'allow', route: { access: 'core-read', operation: 'list-ingestions', requiredScope: 'core.library.read' } };
    if (ingestionDetailPath.test(pathname)) return { kind: 'allow', route: { access: 'core-read', operation: 'get-ingestion', requiredScope: 'core.library.read' } };
    if (pathname === '/core/v1/admin/accounts') return { kind: 'allow', route: { access: 'core-read', operation: 'admin-accounts', requiredScope: 'core.accounts.admin' } };
    if (pathname === '/core/v1/admin/groups') return { kind: 'allow', route: { access: 'core-read', operation: 'admin-groups', requiredScope: 'core.accounts.admin' } };
    return { kind: 'deny' };
  }
  if (method === 'POST') {
    if (pathname === '/core/v1/me/analysis-profile') return {kind:'allow',route:{access:'core-write',operation:'set-analysis-profile',requiredScope:'core.registry.use'}};
    if (pathname === '/core/v1/me/search-profile') return {kind:'allow',route:{access:'core-write',operation:'set-search-profile',requiredScope:'core.registry.use'}};
    if (pathname === '/core/v1/me/preferences') return {kind:'allow',route:{access:'core-write',operation:'set-preferences',requiredScope:'core.library.write'}};
    if (pathname === '/core/v1/ingestions') return { kind: 'allow', route: { access: 'core-write', operation: 'create-ingestion', requiredScope: 'core.uploads.write' } };
    if (postAddTagsPath.test(pathname)) return { kind: 'allow', route: { access: 'core-write', operation: 'add-post-tags', requiredScope: 'core.library.write' } };
    if (postFavoritePath.test(pathname)) return { kind: 'allow', route: { access: 'core-write', operation: 'set-post-favorite', requiredScope: 'core.library.write' } };
    if (postSoftDeletePath.test(pathname)) return { kind: 'allow', route: { access: 'core-write', operation: 'soft-delete-post', requiredScope: 'core.library.write' } };
    if (pathname === '/core/v1/pools') return { kind: 'allow', route: { access: 'core-write', operation: 'create-pool', requiredScope: 'core.library.write' } };
    if (pathname === '/core/v1/smart-collections') return { kind: 'allow', route: { access: 'core-write', operation: 'create-smart-collection', requiredScope: 'core.library.write' } };
    if (trashRestorePath.test(pathname)) return { kind: 'allow', route: { access: 'core-write', operation: 'restore-trash', requiredScope: 'core.library.write' } };
    if (pathname === '/core/v1/resources') return { kind: 'allow', route: { access: 'core-write', operation: 'create-resource', requiredScope: 'core.registry.write' } };
    if (revisionsPath.test(pathname)) return { kind: 'allow', route: { access: 'core-write', operation: 'create-revision', requiredScope: 'core.registry.write' } };
    if (activationPath.test(pathname)) return { kind: 'allow', route: { access: 'core-write', operation: 'activate-resource', requiredScope: 'core.registry.write' } };
    if (archivePath.test(pathname)) return { kind: 'allow', route: { access: 'core-write', operation: 'archive-resource', requiredScope: 'core.registry.write' } };
    if (pauseStatePath.test(pathname)) return { kind: 'allow', route: { access: 'core-write', operation: 'pause-resource', requiredScope: 'core.registry.write' } };
    if (adminAccountActionPath.test(pathname)) return { kind: 'allow', route: { access: 'core-write', operation: 'admin-accounts', requiredScope: 'core.accounts.admin' } };
    if (pathname === '/core/v1/admin/groups' || adminGroupMembersPath.test(pathname)) return { kind: 'allow', route: { access: 'core-write', operation: 'admin-groups', requiredScope: 'core.accounts.admin' } };
  }
  if (method === 'PATCH' && resourcePath.test(pathname)) {
    return { kind: 'allow', route: { access: 'core-write', operation: 'update-resource', requiredScope: 'core.registry.write' } };
  }
  if (method === 'PATCH' && poolPath.test(pathname)) {
    return { kind: 'allow', route: { access: 'core-write', operation: 'update-pool', requiredScope: 'core.library.write' } };
  }
  if (method === 'PATCH' && smartCollectionPath.test(pathname)) {
    return { kind: 'allow', route: { access: 'core-write', operation: 'update-smart-collection', requiredScope: 'core.library.write' } };
  }
  if (method === 'PATCH' && permissionsPath.test(pathname)) {
    return { kind: 'allow', route: { access: 'core-write', operation: 'patch-permissions', requiredScope: 'core.registry.write' } };
  }
  if (method === 'DELETE' && adminGroupMemberPath.test(pathname)) {
    return { kind: 'allow', route: { access: 'core-write', operation: 'admin-groups', requiredScope: 'core.accounts.admin' } };
  }
  return { kind: 'deny' };
}

export function validateCoreQuery(route: CoreRoute, query: string): boolean {
  if (!query) return route.operation !== 'get-impact';
  const params = new URLSearchParams(query);
  for (const key of params.keys()) {
    if (params.getAll(key).length !== 1) return false;
  }
  if (route.access === 'core-read' && (route.operation === 'admin-accounts' || route.operation === 'admin-groups')) {
    return params.size === 1 && /^[1-9][0-9]{0,18}$/.test(params.get('after') ?? '');
  }
  if (route.operation === 'list-ingestions') {
    if (params.has('idempotency_key')) {
      return params.size === 1 && /^[a-zA-Z0-9._:-]{1,128}$/.test(params.get('idempotency_key')!);
    }
    for (const [key, value] of params.entries()) {
      if (key === 'before' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value)) continue;
      if (key === 'limit' && /^(?:[1-9]|[1-4][0-9]|50)$/.test(value)) continue;
      return false;
    }
    return true;
  }
  if (route.operation === 'list-resources') {
    for (const [key, value] of params.entries()) {
      if (key === 'kind') {
        if (!['connection', 'model', 'profile', 'strategy'].includes(value)) return false;
      } else if (key === 'state') {
        if (!['draft', 'active', 'archived'].includes(value)) return false;
      } else if (key === 'after') {
        if (!/^[0-9]{1,19}$/.test(value)) return false;
      } else if (key === 'workflow_contract') {
        if (!['analysis', 'search'].includes(value)) return false;
      } else if (key === 'q') {
        if (value.length < 1 || value.length > 120 || /[\u0000-\u001f\u007f]/.test(value)) return false;
      } else {
        return false;
      }
    }
    return true;
  }
  if (route.operation === 'list-revisions') {
    for (const [key, value] of params.entries()) {
      if (key === 'after' && !/^[0-9]{1,19}$/.test(value)) return false;
      else if (key === 'order' && !['asc', 'desc'].includes(value)) return false;
      else if (key !== 'after' && key !== 'order') return false;
    }
    return true;
  }
  if (route.operation === 'get-permissions') {
    const keys = [...params.keys()];
    return keys.every(k => k === 'after') && /^[0-9]{1,19}$/.test(params.get('after') ?? '');
  }
  if (route.operation === 'get-revision') {
    const keys = [...params.keys()];
    return keys.every(k => k === 'view') && params.get('view') === 'editor';
  }
  if (route.operation === 'get-dependencies') {
    const keys = [...params.keys()];
    return keys.every(k => k === 'revision_id') && /^[1-9][0-9]{0,18}$/.test(params.get('revision_id') ?? '');
  }
  if (route.operation === 'get-effective-permissions') {
    const keys = [...params.keys()];
    return keys.every(k => k === 'user_id') && /^[1-9][0-9]{0,10}$/.test(params.get('user_id') ?? '');
  }
  if (route.operation === 'list-principals') {
    for (const [key, value] of params.entries()) {
      if (key === 'type' && !['user', 'group'].includes(value)) return false;
      if (key === 'q' && (value.length > 80 || /[\u0000-\u001f\u007f]/.test(value))) return false;
      if (key !== 'type' && key !== 'q') return false;
    }
    return true;
  }
  if (route.operation === 'get-impact') {
    const action = params.get('action');
    if (action === 'activate' && !params.has('revision_id')) return false;
    if (!action || !['archive', 'pause', 'resume', 'activate'].includes(action)) return false;
    for (const [key, value] of params.entries()) {
      if (key === 'action') continue;
      if (key === 'revision_id' && /^[1-9][0-9]{0,15}$/.test(value) && Number.isSafeInteger(Number(value))) continue;
      return false;
    }
    return true;
  }
  if (route.operation === 'list-pools' || route.operation === 'list-smart-collections' || route.operation === 'list-trash') {
    for (const [key, value] of params.entries()) {
      if (key === 'limit' && /^(?:[1-9]|[1-9][0-9]|100)$/.test(value)) continue;
      if (key === 'cursor' && /^[a-zA-Z0-9._-]{1,512}$/.test(value)) continue;
      if (key === 'q' && value.length <= 100 && !/[\u0000-\u001f\u007f]/.test(value) && route.operation !== 'list-trash') continue;
      return false;
    }
    return true;
  }
  if (route.operation === 'list-posts' || route.operation === 'list-tags') {
    for (const [key, value] of params.entries()) {
      if (key === 'limit' && !/^[1-9][0-9]{0,2}$/.test(value)) return false;
      if (key === 'after' && !/^[0-9]{1,19}$/.test(value)) return false;
      if (key === 'rating' && !['s', 'q', 'e'].includes(value)) return false;
      if ((key === 'tags' || key === 'q') && (value.length > 256 || /[\u0000-\u001f\u007f]/.test(value))) return false;
      if (route.operation === 'list-posts' && key === 'sort' && ['newest', 'oldest'].includes(value)) continue;
      if (route.operation === 'list-posts' && key === 'collection' && value === 'favorites') continue;
      if (route.operation === 'list-posts' && key === 'match' && ['exact', 'contains'].includes(value)) continue;
      if (route.operation === 'list-posts' && key === 'exclude' && value.length <= 256 && !/[\u0000-\u001f\u007f]/.test(value)) continue;
      if (route.operation === 'list-posts' && (key === 'min_width' || key === 'min_height') && /^[1-9][0-9]{0,5}$/.test(value) && Number(value) <= 100000) continue;
      if (!['limit', 'after', 'rating', 'tags', 'q'].includes(key)) return false;
    }
    return true;
  }
  return false;
}
