import { managedAIRoute, validManagedAIQuery, type ManagedAIRoute } from './managed-ai-policy.ts';
import type { IncomingMessage } from 'node:http';
import { isUploadPlan, usesAI } from '../src/core/upload-plans.ts';
import { isRefreshPlan } from '../src/core/analysis-refresh.ts';
export type GatewayRoute = Readonly<{
  managedAI?: ManagedAIRoute;
  access: 'public' | 'client' | 'admin';
  response: 'json' | 'media' | 'events';
  body: 'none' | 'json' | 'upload';
  operation?: 'post-soft-delete' | 'deletion-intent' | 'metadata' | 'search' | 'refresh' | 'admin-write' | 'transfer' | 'provider-usage' | 'proposal-list' | 'incident-list' | 'ops-read' | 'reprocess' | 'profile-apply' | 'native-media-link' | 'native-similar' | 'core-search' | 'core-graph' | 'core-runtime-status' | 'core-runtime-probe' | 'budget-admin-read' | 'budget-admin-write' | 'cred-write' | 'step-retry' | 'graph-read' | 'review-read' | 'review-item' | 'duplicates' | 'resolve-duplicate' | 'job-attention' | 'characters' | 'character-detail' | 'build-info' | 'writeback-export' | 'snapshot-rebuild';
}>;
const post = '[1-9][0-9]{0,15}';
const uuid = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const crop = new RegExp('^/v1/regions/' + uuid + '/crop$');
const metadata = new RegExp('^/v1/booru/posts/' + post + '$');
const deletionIntent = new RegExp('^/v1/assets/' + uuid + '/deletion-intent$');
const transfer = new RegExp('^/v1/assets/' + uuid + '/transfer-approval$');
const proposal = new RegExp('^/v1/writeback/proposals/' + uuid + '$');
const proposalAction = new RegExp('^/v1/writeback/proposals/' + uuid + '/(?:approve|reject)$');
const incidentAction = new RegExp('^/v1/writeback/incidents/' + uuid + '/resolve$');
const refresh = new RegExp('^/v1/assets/' + uuid + '/analysis/refresh$');
const rerank = new RegExp('^/v1/search/sets/' + uuid + '/rerank$');
const media = new RegExp('^/v1/(?:booru/posts/' + post + '|assets/' + uuid + ')/media/(?:original|sample|preview)$');
const client = new RegExp('^/v1/(?:booru(?:/posts(?:/' + post + ')?|/tags|/pools(?:/' + post + ')?)?|assets/' + uuid + '(?:/observations|/snapshot|/regions|/comparisons|/relationships|/processing|/transfer-approval)?|jobs(?:/' + uuid + '(?:/failures)?)?|uploads|search/spaces|search/sets/' + uuid + '|system/ai)$');
const events = new RegExp('^/v1/jobs/' + uuid + '/events$');
const stageRetry = new RegExp('^/v1/jobs/' + uuid + '/steps/' + uuid + '/retry$');
const reprocess = new RegExp('^/v1/assets/' + uuid + '/reprocess$');
const profileApply = new RegExp('^/v1/assets/' + uuid + '/profile-apply$');
const nativeMediaLink = new RegExp('^/v1/core/posts/' + post + '/asset-link$');
const nativeSimilar = new RegExp('^/v1/core/posts/' + post + '/similar$');
const runtimeStatus = new RegExp('^/v1/core/resources/'+post+'/revisions/'+post+'/runtime-status$');
const runtimeProbe = new RegExp('^/v1/core/resources/'+post+'/revisions/'+post+'/runtime-probe$');
const graphRead = new RegExp('^/v1/graph/nodes/' + uuid + '/neighborhood$');
const atlasRead = new RegExp('^/v1/atlas/projections/' + uuid + '$');
const reviewItem = new RegExp('^/v1/review/items/' + uuid + '$');
const duplicateResolution = new RegExp('^/v1/duplicate-groups/' + uuid + '/resolution$');
const characterDetail = new RegExp('^/v1/characters/' + uuid + '$');
const reviewDecision = new RegExp('^/v1/review/items/' + uuid + '/(?:approve|reject)$');
const storageReconcile = new RegExp('^/v1/jobs/' + uuid + '/storage/reconcile$');
const metadataRefresh = new RegExp('^/v1/jobs/' + uuid + '/metadata/refresh$');
const entitySplit = new RegExp('^/v1/review/entities/' + uuid + '/split$');
const assetLifecycle = new RegExp('^/v1/assets/' + uuid + '/lifecycle$');
const writebackPlan = new RegExp('^/v1/assets/' + uuid + '/writeback/plan$');
const humanObservation = new RegExp('^/v1/assets/' + uuid + '/observations$');
const snapshotRebuild = new RegExp('^/v1/assets/' + uuid + '/snapshot/rebuild$');
const favoritedBy = new RegExp('^/v1/booru/posts/' + post + '/favorites$');
const jobAction = new RegExp('^/v1/jobs/' + uuid + '/(?:retry|cancel)$');
const credMeta = /^\/v1\/credentials\/[a-zA-Z0-9_-]{1,96}\/metadata$/;
const credWrite = /^\/v1\/credentials\/[a-zA-Z0-9_-]{1,96}(?:\/revoke)?$/;
const budgetAccount = /^\/v1\/admin\/budgets\/[a-zA-Z0-9_.:-]{1,128}$/;
const budgetResolve = new RegExp('^/v1/admin/budgets/reservations/' + uuid + '/resolve$');
export function classifyGatewayRoute(method: string, pathname: string): GatewayRoute | null {
  if (method === 'GET') {
    if (reviewItem.test(pathname)) return {access:'admin',response:'json',body:'none',operation:'review-item'};
    const operation = pathname === '/v1/duplicate-groups' ? 'duplicates'
      : pathname === '/v1/jobs/attention' ? 'job-attention'
      : pathname === '/v1/characters' ? 'characters'
      : characterDetail.test(pathname) ? 'character-detail'
      : pathname === '/v1/build-info' ? 'build-info' : null;
    if (operation) return {access:'client',response:'json',body:'none',operation};
  }
  if (method === 'POST' && duplicateResolution.test(pathname))
    return {access:'client',response:'json',body:'json',operation:'resolve-duplicate'};
  const managedAI=managedAIRoute(method,pathname);
  if(managedAI)return {access:'admin',response:'json',body:managedAI.body,managedAI};
  if (method === 'GET' && runtimeStatus.test(pathname)) return {access:'client',response:'json',body:'none',operation:'core-runtime-status'};
  if (method === 'GET' && nativeMediaLink.test(pathname)) return {access:'client',response:'json',body:'none',operation:'native-media-link'};
  if (method === 'GET' || method === 'HEAD') {
    if (credMeta.test(pathname)) return { access: 'client', response: 'json', body: 'none', operation: 'ops-read' };
    if (pathname === '/health/live' || pathname === '/health/ready' || pathname === '/v1/capabilities') return { access: 'public', response: 'json', body: 'none' };
    if (pathname === '/v1/admin/budgets' || pathname === '/v1/admin/budgets/audit' || budgetAccount.test(pathname)) return { access: 'admin', response: 'json', body: 'none', operation: 'budget-admin-read' };
    if (favoritedBy.test(pathname)) return {access:'client',response:'json',body:'none',operation:'ops-read'};
    if (graphRead.test(pathname)) return { access:'client', response:'json', body:'none', operation:'graph-read' };
    if (atlasRead.test(pathname)) return { access:'client', response:'json', body:'none', operation:'ops-read' };
    if (pathname==='/v1/lifecycle/status'||assetLifecycle.test(pathname)) return {access:'admin',response:'json',body:'none',operation:'ops-read'};
    if (pathname==='/v1/writeback/export') return {access:'admin',response:'json',body:'none',operation:'writeback-export'};
    if (pathname==='/v1/review/items') return { access:'admin', response:'json', body:'none', operation:'review-read' };
    if (['/v1/system/health', '/v1/workers', '/v1/system/messaging', '/v1/frontend/diagnostics'].includes(pathname)) return { access: 'admin', response: 'json', body: 'none' };
    if (pathname === '/v1/system/providers') return {access:'admin',response:'json',body:'none',operation:'provider-usage'};
    if (pathname === '/v1/writeback/proposals') return {access:'admin',response:'json',body:'none',operation:'proposal-list'};
    if (pathname === '/v1/writeback/incidents') return {access:'admin',response:'json',body:'none',operation:'incident-list'};
    if (['/v1/system/storage','/v1/writeback/status'].includes(pathname) || proposal.test(pathname)) return {access:'admin',response:'json',body:'none',operation:'ops-read'};
    if (media.test(pathname) || crop.test(pathname)) return { access: 'client', response: 'media', body: 'none' };
    if (method === 'GET' && events.test(pathname)) return { access: 'client', response: 'events', body: 'none' };
    if (client.test(pathname)) return { access: 'client', response: 'json', body: 'none' };
  }
  if (method === 'PUT' && budgetAccount.test(pathname)) return { access: 'admin', response: 'json', body: 'json', operation: 'budget-admin-write' };
  if (method === 'PATCH' && pathname === '/v1/writeback/settings') return {access:'admin',response:'json',body:'json',operation:'admin-write'};
  if (method === 'DELETE' && metadata.test(pathname)) return {access:'client',response:'json',body:'none',operation:'post-soft-delete'};
  if (method === 'DELETE' && transfer.test(pathname)) return {access:'client',response:'json',body:'none',operation:'transfer'};
  if (method === 'PATCH' && metadata.test(pathname)) return {access:'client',response:'json',body:'json',operation:'metadata'};
  if (method === 'POST') {
    if (pathname === '/v1/core/search') return {access:'client',response:'json',body:'json',operation:'core-search'};
    if (pathname === '/v1/core/graph') return {access:'client',response:'json',body:'json',operation:'core-graph'};
    if (budgetResolve.test(pathname)) return {access:'admin',response:'json',body:'json',operation:'budget-admin-write'};
    if (nativeSimilar.test(pathname)) return {access:'client',response:'json',body:'json',operation:'native-similar'};
    if (runtimeProbe.test(pathname)) return {access:'client',response:'json',body:'none',operation:'core-runtime-probe'};
    if (nativeMediaLink.test(pathname)) return {access:'client',response:'json',body:'none',operation:'native-media-link'};
    if (credWrite.test(pathname)) return { access: 'client', response: 'json', body: 'json', operation: 'cred-write' };
    if(snapshotRebuild.test(pathname))return {access:'admin',response:'json',body:'none',operation:'snapshot-rebuild'};
    if(humanObservation.test(pathname))return {access:'admin',response:'json',body:'json',operation:'admin-write'};
    if (pathname==='/v1/lifecycle/scan'||writebackPlan.test(pathname))return {access:'admin',response:'json',body:'none',operation:'admin-write'};
    if (deletionIntent.test(pathname)) return {access:'client',response:'json',body:'json',operation:'deletion-intent'};
    if (proposalAction.test(pathname) || incidentAction.test(pathname) || reviewDecision.test(pathname) || storageReconcile.test(pathname) || entitySplit.test(pathname) || ['/v1/atlas/projections','/v1/graph/similarity/rebuild','/v1/review/entities/merge','/v1/writeback/run','/v1/writeback/reconcile'].includes(pathname)) return {access:'admin',response:'json',body:'json',operation:'admin-write'};
    if (transfer.test(pathname)) return {access:'client',response:'json',body:'json',operation:'transfer'};
    if (metadataRefresh.test(pathname)) return {access:'client',response:'json',body:'none',operation:'step-retry'};
    if (refresh.test(pathname)) return {access:'client',response:'json',body:'none',operation:'refresh'};
    if (stageRetry.test(pathname)) return {access:'client',response:'json',body:'none',operation:'step-retry'};
    if (reprocess.test(pathname)) return {access:'client',response:'json',body:'json',operation:'reprocess'};
    if (profileApply.test(pathname)) return {access:'client',response:'json',body:'json',operation:'profile-apply'};
    if (jobAction.test(pathname)) return { access: 'client', response: 'json', body: 'none' };
    if (['/v1/search/text','/v1/search/image','/v1/search/hybrid'].includes(pathname) || rerank.test(pathname)) return { access: 'client', response: 'json', body: 'json', operation:'search' };
    if (pathname === '/v1/uploads') return { access: 'client', response: 'json', body: 'upload' };
  }
  return null;
}
/** Host mode only accepts direct loopback. In the container, the server
 * listens exclusively on an owner-private Unix socket shared with Caddy.
 * Forwarded peer headers never participate in authorization. */
export function isTrustedGatewayPeer(req: IncomingMessage): boolean {
  return process.env.BOOELUO_GATEWAY_CONTAINER === '1'
    ? req.socket.remoteAddress === undefined && req.socket.remoteFamily === undefined
    : ['127.0.0.1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '');
}
export function isAllowedFrontendHost(host: string | undefined, port: number, publicHost = '127.0.0.1'): boolean {
  return host === '127.0.0.1:' + port || host === publicHost + ':' + port;
}
/** Host allowlist is explicit, and every mutation requires the exact matching HTTP Origin.
 * A matching Origin is CSRF protection, not user authentication on a shared network. */
export function isLocalRequest(headers: IncomingMessage['headers'], port: number, method = 'GET', publicHost = '127.0.0.1'): boolean {
  if (!isAllowedFrontendHost(headers.host, port, publicHost)) return false;
  const origin = 'http://' + headers.host;
  if (headers.origin !== undefined && headers.origin !== origin) return false;
  if (method !== 'GET' && method !== 'HEAD' && headers.origin !== origin) return false;
  const site = headers['sec-fetch-site'];
  return site === undefined || site === 'same-origin' || site === 'none';
}
export type BodyDecision = { ok: true; headers: Record<string, string> } | { ok: false; status: number; code: string };
/** Do not buffer, decode or interpret input file bytes in the gateway. */
export function bodyPolicy(route: GatewayRoute, headers: IncomingMessage['headers'], query: string): BodyDecision {
  const reject = (status: number, code: string): BodyDecision => ({ ok: false, status, code });
  if (headers['transfer-encoding']) return reject(411, 'length_required');
  const rawLength = headers['content-length'];
  if(route.managedAI){
    const ai=route.managedAI;
    if(!validManagedAIQuery(ai,query))return reject(400,'invalid_parameter');
    if(ai.body==='none')return rawLength===undefined||rawLength==='0'?{ok:true,headers:{}}:reject(400,'unexpected_body');
    if(typeof rawLength!=='string'||!/^[1-9][0-9]{0,8}$/.test(rawLength))return reject(411,'length_required');
    if(Number(rawLength)>ai.maxBytes)return reject(413,'body_too_large');
    if(headers['content-type']!=='application/json')return reject(415,'unsupported_media_type');
    const out:Record<string,string>={'Content-Type':'application/json','Content-Length':rawLength};
    if(ai.idempotency){
      const key=headers['idempotency-key'];
      if(typeof key!=='string'||!/^[A-Za-z0-9._-]{1,128}$/.test(key))return reject(400,'invalid_idempotency_key');
      out['Idempotency-Key']=key;
    }
    return {ok:true,headers:out};
  }
  if (route.operation && ['metadata','search','admin-write','transfer','ops-read','deletion-intent','native-media-link','core-runtime-status','core-runtime-probe','core-search','core-graph','cred-write','budget-admin-write'].includes(route.operation) && query) return reject(400, 'invalid_parameter');
  if (route.operation === 'budget-admin-read' && query) {
    const params = new URLSearchParams(query);
    if ([...params.keys()].some(k => !['limit', 'account_id'].includes(k) || params.getAll(k).length !== 1)) return reject(400, 'invalid_parameter');
    const lim = params.get('limit');
    if (lim !== null && (!/^[1-9][0-9]{0,2}$/.test(lim) || Number(lim) > 500)) return reject(400, 'invalid_parameter');
    const acc = params.get('account_id');
    if (acc !== null && !/^[a-zA-Z0-9_.:-]{1,128}$/.test(acc)) return reject(400, 'invalid_parameter');
  }
  if(route.operation==='snapshot-rebuild') {
    const params=new URLSearchParams(query),rev=params.get('revision');
    if([...params.keys()].some(k=>!['revision','writeback'].includes(k)||params.getAll(k).length!==1)||!rev||! /^[1-9][0-9]*$/.test(rev)||!Number.isSafeInteger(Number(rev))||params.get('writeback')!=='false')return reject(400,'invalid_parameter');
  }
  if (route.operation==='writeback-export') {
    const params=new URLSearchParams(query);
    const limit=params.get('limit'),state=params.get('state');
    if([...params.keys()].some(k=>!['format','limit','state'].includes(k)||params.getAll(k).length!==1)||params.get('format')!=='json'||!limit||! /^[1-9][0-9]{0,2}$/.test(limit)||Number(limit)>100||!state||state.split(',').some(x=>!['proposed','approved','sending','ambiguous','applied','rejected','superseded','stale','failed','blocked'].includes(x)))return reject(400,'invalid_parameter');
  }
  if (query && (route.operation === 'review-item' || route.operation === 'resolve-duplicate' || route.operation === 'build-info'))
    return reject(400, 'invalid_parameter');
  if (route.operation && ['review-read','duplicates','job-attention','characters','character-detail'].includes(route.operation)) {
    const params = new URLSearchParams(query);
    for (const [key,value] of params) {
      if (params.getAll(key).length !== 1) return reject(400,'invalid_parameter');
      if (key === 'limit' && /^(?:[1-9][0-9]?|100)$/.test(value)) continue;
      if (key === 'cursor' && /^[A-Za-z0-9_-]{1,512}$/.test(value)) continue;
      if (route.operation === 'review-read') {
        if (key === 'state' && ['open','approved','rejected'].includes(value)) continue;
        if (key === 'order' && ['oldest','newest'].includes(value)) continue;
        if (key === 'kind' && ['entity_link','entity_merge'].includes(value)) continue;
        if (key === 'unread' && ['true','false'].includes(value)) continue;
      }
      if (route.operation === 'job-attention') {
        if (key === 'reason' && ['uncertain','approval','retryable'].includes(value)) continue;
        if (key === 'post_id' && /^[1-9][0-9]{0,15}$/.test(value) && Number.isSafeInteger(Number(value))) continue;
      }
      if (route.operation === 'characters' && key === 'q' && value.length <= 100 && !/[\u0000-\u001f\u007f]/.test(value)) continue;
      if (route.operation === 'character-detail' && key === 'with' && new RegExp('^'+uuid+'$').test(value)) continue;
      return reject(400,'invalid_parameter');
    }
  }
  if (route.operation==='graph-read') {
    const params=new URLSearchParams(query);
    const allowed=['hops','max_nodes','max_edges','relations'];
    if([...params.keys()].some(k=>!allowed.includes(k)||params.getAll(k).length!==1))return reject(400,'invalid_parameter');
    for(const [key,max] of [['hops',2],['max_nodes',200],['max_edges',500],['limit',50]] as const) {
      const value=params.get(key);if(value!==null&&(!/^[1-9][0-9]{0,2}$/.test(value)||Number(value)>max))return reject(400,'invalid_parameter');
    }
    const state=params.get('state'),relations=params.get('relations');
    if(state!==null&&!['open','approved','rejected'].includes(state))return reject(400,'invalid_parameter');
    if(relations!==null&&!/^[A-Za-z0-9_]{1,64}(?:,[A-Za-z0-9_]{1,64}){0,15}$/.test(relations))return reject(400,'invalid_parameter');
  }
  if (route.operation === 'provider-usage' || route.operation === 'proposal-list' || route.operation === 'incident-list') {
    const params = new URLSearchParams(query);
    const allowed = route.operation === 'provider-usage' ? ['window'] : route.operation === 'proposal-list' ? ['state','asset_id','after','limit'] : ['open','limit'];
    if ([...params.keys()].some(k => !allowed.includes(k) || params.getAll(k).length !== 1)) return reject(400,'invalid_parameter');
    const window = params.get('window'), open = params.get('open'), limit = params.get('limit'), state = params.get('state');
    const states = ['proposed','approved','sending','ambiguous','applied','rejected','superseded','stale','failed','blocked'];
    if ((window !== null && !['1h','24h','7d','30d'].includes(window)) || (open !== null && !['true','false'].includes(open)) || (limit !== null && (!/^[1-9][0-9]{0,2}$/.test(limit) || Number(limit)>500)) || (state !== null && state.split(',').some(v => !states.includes(v))) || ['asset_id','after'].some(k=>params.has(k)&&!new RegExp('^'+uuid+'$').test(params.get(k)??''))) return reject(400,'invalid_parameter');
  }
  if (route.operation === 'post-soft-delete') {
    const params=new URLSearchParams(query),reason=params.get('reason');
    if([...params.keys()].some(k=>k!=='reason')||params.getAll('reason').length!==1||!reason?.trim()||Buffer.byteLength(reason,'utf8')>200||/[\u0000-\u001f\u007f]/.test(reason))return reject(400,'invalid_delete_reason');
  }
  if (route.operation === 'refresh') {
    const params = new URLSearchParams(query); const plan=params.get('plan');
    if ([...params.keys()].some(k=>k!=='plan') || params.getAll('plan').length!==1 || !isRefreshPlan(plan)) return reject(400,'invalid_refresh_plan');
    const key=headers['idempotency-key'];
    if (typeof key!=='string'||! /^[A-Za-z0-9._-]{1,128}$/.test(key)) return reject(400,'invalid_idempotency_key');
    if (rawLength !== undefined && rawLength !== '0') return reject(400,'unexpected_body');
    return {ok:true,headers:{'Idempotency-Key':key}};
  }
  if (route.operation === 'step-retry' || route.operation === 'reprocess' || route.operation === 'profile-apply') {
    if (query) return reject(400,'invalid_parameter');
    const key=headers['idempotency-key'];
    if (typeof key!=='string'||! /^[A-Za-z0-9._-]{1,128}$/.test(key)) return reject(400,'invalid_idempotency_key');
    if (route.operation==='step-retry') {
      if(rawLength!==undefined&&rawLength!=='0')return reject(400,'unexpected_body');
      return {ok:true,headers:{'Idempotency-Key':key}};
    }
    if(typeof rawLength!=='string'||! /^[1-9][0-9]{0,3}$/.test(rawLength)||Number(rawLength)>2048)return reject(400,'invalid_reprocess_body');
    if(headers['content-type']!=='application/json')return reject(415,'unsupported_media_type');
    return {ok:true,headers:{'Idempotency-Key':key,'Content-Type':'application/json','Content-Length':rawLength}};
  }
  if(route.operation==='native-similar'){
    if(query)return reject(400,'invalid_parameter');
    if(typeof rawLength!=='string'||!/^[1-9][0-9]{0,3}$/.test(rawLength)||Number(rawLength)>1024)return reject(400,'invalid_search_body');
    if(headers['content-type']!=='application/json')return reject(415,'unsupported_media_type');
    return {ok:true,headers:{'Content-Type':'application/json','Content-Length':rawLength}};
  }
  if (route.body === 'none') {
    if (rawLength !== undefined && rawLength !== '0') return reject(400, 'unexpected_body');
    return { ok: true, headers: {} };
  }
  if (typeof rawLength !== 'string' || !/^[1-9][0-9]{0,8}$/.test(rawLength)) return reject(411, 'length_required');
  const n = Number(rawLength);
  if (n > (route.body === 'upload' ? 16777216 : 32768)) return reject(413, 'body_too_large');
  const type = headers['content-type'];
  if (route.body === 'json') {
    if ((route.operation === 'admin-write' || route.operation === 'transfer' || route.operation === 'deletion-intent') && n > 2048) return reject(413,'body_too_large');
    if (type !== 'application/json') return reject(415, 'unsupported_media_type');
    return { ok: true, headers: { 'Content-Type': type, 'Content-Length': rawLength } };
  }
  if (type !== 'image/jpeg' && type !== 'image/png') return reject(415, 'unsupported_media_type');
  const key = headers['idempotency-key'];
  if (typeof key !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(key)) return reject(400, 'invalid_idempotency_key');
  const params = new URLSearchParams(query);
  if ([...params.keys()].some((k) => k !== 'plan' && k !== 'external_transfer' && k !== 'batch' && k !== 'writeback' && k !== 'filename') || [...params.keys()].some((k) => params.getAll(k).length !== 1)) return reject(400, 'invalid_upload_query');
  const plan = params.get('plan');
  if (!isUploadPlan(plan)) return reject(400, 'invalid_upload_plan');
  if (usesAI(plan) && params.get('external_transfer') !== 'approve') return reject(403, 'transfer_not_approved');
  if (!usesAI(plan) && params.has('external_transfer')) return reject(400, 'unexpected_transfer_approval');
  const writeback = params.get('writeback');
  if (writeback !== null && writeback !== 'false' && writeback !== 'true') return reject(400, 'invalid_writeback');
  const filename=params.get('filename');
  if(filename!==null&&(!filename||filename==='.'||filename==='..'||Buffer.byteLength(filename,'utf8')>255||/[\p{Cc}\/\\]/u.test(filename)))return reject(400,'invalid_filename');
  const batch = params.get('batch');
  if (batch !== null && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(batch)) return reject(400, 'invalid_batch');
  return { ok: true, headers: { 'Content-Type': type, 'Content-Length': rawLength, 'Idempotency-Key': key } };
}
