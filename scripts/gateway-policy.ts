import type { IncomingMessage } from 'node:http';
import { isUploadPlan, usesAI } from '../src/core/upload-plans.ts';
import { isRefreshPlan } from '../src/core/analysis-refresh.ts';
export type GatewayRoute = Readonly<{
  access: 'public' | 'client' | 'admin';
  response: 'json' | 'media' | 'events';
  body: 'none' | 'json' | 'upload';
  operation?: 'post-soft-delete' | 'deletion-intent' | 'metadata' | 'search' | 'refresh' | 'admin-write' | 'transfer' | 'provider-usage' | 'proposal-list' | 'incident-list' | 'ops-read' | 'reprocess' | 'step-retry' | 'graph-read' | 'review-read' | 'writeback-export' | 'snapshot-rebuild';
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
const graphRead = new RegExp('^/v1/graph/nodes/' + uuid + '/neighborhood new RegExp('^/v1/jobs/' + uuid + '/(?:retry|cancel)$');
export function classifyGatewayRoute(method: string, pathname: string): GatewayRoute | null {
  if (method === 'GET' || method === 'HEAD') {
    if (pathname === '/health/live' || pathname === '/health/ready') return { access: 'public', response: 'json', body: 'none' };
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
  if (method === 'PATCH' && pathname === '/v1/writeback/settings') return {access:'admin',response:'json',body:'json',operation:'admin-write'};
  if (method === 'DELETE' && metadata.test(pathname)) return {access:'client',response:'json',body:'none',operation:'post-soft-delete'};
  if (method === 'DELETE' && transfer.test(pathname)) return {access:'client',response:'json',body:'none',operation:'transfer'};
  if (method === 'PATCH' && metadata.test(pathname)) return {access:'client',response:'json',body:'json',operation:'metadata'};
  if (method === 'POST') {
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
    if (jobAction.test(pathname)) return { access: 'client', response: 'json', body: 'none' };
    if (['/v1/search/text','/v1/search/image','/v1/search/hybrid'].includes(pathname) || rerank.test(pathname)) return { access: 'client', response: 'json', body: 'json', operation:'search' };
    if (pathname === '/v1/uploads') return { access: 'client', response: 'json', body: 'upload' };
  }
  return null;
}
export function isLocalRequest(headers: IncomingMessage['headers'], port: number, method = 'GET'): boolean {
  const host = '127.0.0.1:' + port;
  const origin = 'http://' + host;
  if (headers.host !== host || (headers.origin !== undefined && headers.origin !== origin)) return false;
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
  if (route.operation && ['metadata','search','admin-write','transfer','ops-read','deletion-intent'].includes(route.operation) && query) return reject(400, 'invalid_parameter');
  if(route.operation==='snapshot-rebuild') {
    const params=new URLSearchParams(query),rev=params.get('revision');
    if([...params.keys()].some(k=>!['revision','writeback'].includes(k)||params.getAll(k).length!==1)||!rev||! /^[1-9][0-9]*$/.test(rev)||!Number.isSafeInteger(Number(rev))||params.get('writeback')!=='false')return reject(400,'invalid_parameter');
  }
  if (route.operation==='writeback-export') {
    const params=new URLSearchParams(query);
    const limit=params.get('limit'),state=params.get('state');
    if([...params.keys()].some(k=>!['format','limit','state'].includes(k)||params.getAll(k).length!==1)||params.get('format')!=='json'||!limit||! /^[1-9][0-9]{0,2}$/.test(limit)||Number(limit)>100||!state||state.split(',').some(x=>!['proposed','approved','sending','ambiguous','applied','rejected','superseded','stale','failed','blocked'].includes(x)))return reject(400,'invalid_parameter');
  }
  if (route.operation==='graph-read' || route.operation==='review-read') {
    const params=new URLSearchParams(query);
    const allowed=route.operation==='graph-read'?['hops','max_nodes','max_edges','relations']:['state','limit'];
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
  if (route.operation === 'step-retry' || route.operation === 'reprocess') {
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
);
const atlasRead = new RegExp('^/v1/atlas/projections/' + uuid + ' new RegExp('^/v1/jobs/' + uuid + '/(?:retry|cancel)$');
export function classifyGatewayRoute(method: string, pathname: string): GatewayRoute | null {
  if (method === 'GET' || method === 'HEAD') {
    if (pathname === '/health/live' || pathname === '/health/ready') return { access: 'public', response: 'json', body: 'none' };
    if (['/v1/system/health', '/v1/workers', '/v1/system/messaging', '/v1/frontend/diagnostics'].includes(pathname)) return { access: 'admin', response: 'json', body: 'none' };
    if (pathname === '/v1/system/providers') return {access:'admin',response:'json',body:'none',operation:'provider-usage'};
    if (pathname === '/v1/writeback/proposals') return {access:'admin',response:'json',body:'none',operation:'proposal-list'};
    if (pathname === '/v1/writeback/incidents') return {access:'admin',response:'json',body:'none',operation:'incident-list'};
    if (['/v1/system/storage','/v1/writeback/status'].includes(pathname) || proposal.test(pathname)) return {access:'admin',response:'json',body:'none',operation:'ops-read'};
    if (media.test(pathname) || crop.test(pathname)) return { access: 'client', response: 'media', body: 'none' };
    if (method === 'GET' && events.test(pathname)) return { access: 'client', response: 'events', body: 'none' };
    if (client.test(pathname)) return { access: 'client', response: 'json', body: 'none' };
  }
  if (method === 'PATCH' && pathname === '/v1/writeback/settings') return {access:'admin',response:'json',body:'json',operation:'admin-write'};
  if (method === 'DELETE' && metadata.test(pathname)) return {access:'client',response:'json',body:'none',operation:'post-soft-delete'};
  if (method === 'DELETE' && transfer.test(pathname)) return {access:'client',response:'json',body:'none',operation:'transfer'};
  if (method === 'PATCH' && metadata.test(pathname)) return {access:'client',response:'json',body:'json',operation:'metadata'};
  if (method === 'POST') {
    if (deletionIntent.test(pathname)) return {access:'client',response:'json',body:'json',operation:'deletion-intent'};
    if (proposalAction.test(pathname) || incidentAction.test(pathname)) return {access:'admin',response:'json',body:'json',operation:'admin-write'};
    if (transfer.test(pathname)) return {access:'client',response:'json',body:'json',operation:'transfer'};
    if (refresh.test(pathname)) return {access:'client',response:'json',body:'none',operation:'refresh'};
    if (stageRetry.test(pathname)) return {access:'client',response:'json',body:'none',operation:'step-retry'};
    if (reprocess.test(pathname)) return {access:'client',response:'json',body:'json',operation:'reprocess'};
    if (jobAction.test(pathname)) return { access: 'client', response: 'json', body: 'none' };
    if (['/v1/search/text','/v1/search/image','/v1/search/hybrid'].includes(pathname) || rerank.test(pathname)) return { access: 'client', response: 'json', body: 'json', operation:'search' };
    if (pathname === '/v1/uploads') return { access: 'client', response: 'json', body: 'upload' };
  }
  return null;
}
export function isLocalRequest(headers: IncomingMessage['headers'], port: number, method = 'GET'): boolean {
  const host = '127.0.0.1:' + port;
  const origin = 'http://' + host;
  if (headers.host !== host || (headers.origin !== undefined && headers.origin !== origin)) return false;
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
  if (route.operation && ['metadata','search','admin-write','transfer','ops-read','deletion-intent'].includes(route.operation) && query) return reject(400, 'invalid_parameter');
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
  if (route.operation === 'step-retry' || route.operation === 'reprocess') {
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
);
const reviewDecision = new RegExp('^/v1/review/items/' + uuid + '/(?:approve|reject) new RegExp('^/v1/jobs/' + uuid + '/(?:retry|cancel)$');
export function classifyGatewayRoute(method: string, pathname: string): GatewayRoute | null {
  if (method === 'GET' || method === 'HEAD') {
    if (pathname === '/health/live' || pathname === '/health/ready') return { access: 'public', response: 'json', body: 'none' };
    if (['/v1/system/health', '/v1/workers', '/v1/system/messaging', '/v1/frontend/diagnostics'].includes(pathname)) return { access: 'admin', response: 'json', body: 'none' };
    if (pathname === '/v1/system/providers') return {access:'admin',response:'json',body:'none',operation:'provider-usage'};
    if (pathname === '/v1/writeback/proposals') return {access:'admin',response:'json',body:'none',operation:'proposal-list'};
    if (pathname === '/v1/writeback/incidents') return {access:'admin',response:'json',body:'none',operation:'incident-list'};
    if (['/v1/system/storage','/v1/writeback/status'].includes(pathname) || proposal.test(pathname)) return {access:'admin',response:'json',body:'none',operation:'ops-read'};
    if (media.test(pathname) || crop.test(pathname)) return { access: 'client', response: 'media', body: 'none' };
    if (method === 'GET' && events.test(pathname)) return { access: 'client', response: 'events', body: 'none' };
    if (client.test(pathname)) return { access: 'client', response: 'json', body: 'none' };
  }
  if (method === 'PATCH' && pathname === '/v1/writeback/settings') return {access:'admin',response:'json',body:'json',operation:'admin-write'};
  if (method === 'DELETE' && metadata.test(pathname)) return {access:'client',response:'json',body:'none',operation:'post-soft-delete'};
  if (method === 'DELETE' && transfer.test(pathname)) return {access:'client',response:'json',body:'none',operation:'transfer'};
  if (method === 'PATCH' && metadata.test(pathname)) return {access:'client',response:'json',body:'json',operation:'metadata'};
  if (method === 'POST') {
    if (deletionIntent.test(pathname)) return {access:'client',response:'json',body:'json',operation:'deletion-intent'};
    if (proposalAction.test(pathname) || incidentAction.test(pathname)) return {access:'admin',response:'json',body:'json',operation:'admin-write'};
    if (transfer.test(pathname)) return {access:'client',response:'json',body:'json',operation:'transfer'};
    if (refresh.test(pathname)) return {access:'client',response:'json',body:'none',operation:'refresh'};
    if (stageRetry.test(pathname)) return {access:'client',response:'json',body:'none',operation:'step-retry'};
    if (reprocess.test(pathname)) return {access:'client',response:'json',body:'json',operation:'reprocess'};
    if (jobAction.test(pathname)) return { access: 'client', response: 'json', body: 'none' };
    if (['/v1/search/text','/v1/search/image','/v1/search/hybrid'].includes(pathname) || rerank.test(pathname)) return { access: 'client', response: 'json', body: 'json', operation:'search' };
    if (pathname === '/v1/uploads') return { access: 'client', response: 'json', body: 'upload' };
  }
  return null;
}
export function isLocalRequest(headers: IncomingMessage['headers'], port: number, method = 'GET'): boolean {
  const host = '127.0.0.1:' + port;
  const origin = 'http://' + host;
  if (headers.host !== host || (headers.origin !== undefined && headers.origin !== origin)) return false;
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
  if (route.operation && ['metadata','search','admin-write','transfer','ops-read','deletion-intent'].includes(route.operation) && query) return reject(400, 'invalid_parameter');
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
  if (route.operation === 'step-retry' || route.operation === 'reprocess') {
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
);
const storageReconcile = new RegExp('^/v1/jobs/' + uuid + '/storage/reconcile new RegExp('^/v1/jobs/' + uuid + '/(?:retry|cancel)$');
export function classifyGatewayRoute(method: string, pathname: string): GatewayRoute | null {
  if (method === 'GET' || method === 'HEAD') {
    if (pathname === '/health/live' || pathname === '/health/ready') return { access: 'public', response: 'json', body: 'none' };
    if (['/v1/system/health', '/v1/workers', '/v1/system/messaging', '/v1/frontend/diagnostics'].includes(pathname)) return { access: 'admin', response: 'json', body: 'none' };
    if (pathname === '/v1/system/providers') return {access:'admin',response:'json',body:'none',operation:'provider-usage'};
    if (pathname === '/v1/writeback/proposals') return {access:'admin',response:'json',body:'none',operation:'proposal-list'};
    if (pathname === '/v1/writeback/incidents') return {access:'admin',response:'json',body:'none',operation:'incident-list'};
    if (['/v1/system/storage','/v1/writeback/status'].includes(pathname) || proposal.test(pathname)) return {access:'admin',response:'json',body:'none',operation:'ops-read'};
    if (media.test(pathname) || crop.test(pathname)) return { access: 'client', response: 'media', body: 'none' };
    if (method === 'GET' && events.test(pathname)) return { access: 'client', response: 'events', body: 'none' };
    if (client.test(pathname)) return { access: 'client', response: 'json', body: 'none' };
  }
  if (method === 'PATCH' && pathname === '/v1/writeback/settings') return {access:'admin',response:'json',body:'json',operation:'admin-write'};
  if (method === 'DELETE' && metadata.test(pathname)) return {access:'client',response:'json',body:'none',operation:'post-soft-delete'};
  if (method === 'DELETE' && transfer.test(pathname)) return {access:'client',response:'json',body:'none',operation:'transfer'};
  if (method === 'PATCH' && metadata.test(pathname)) return {access:'client',response:'json',body:'json',operation:'metadata'};
  if (method === 'POST') {
    if (deletionIntent.test(pathname)) return {access:'client',response:'json',body:'json',operation:'deletion-intent'};
    if (proposalAction.test(pathname) || incidentAction.test(pathname)) return {access:'admin',response:'json',body:'json',operation:'admin-write'};
    if (transfer.test(pathname)) return {access:'client',response:'json',body:'json',operation:'transfer'};
    if (refresh.test(pathname)) return {access:'client',response:'json',body:'none',operation:'refresh'};
    if (stageRetry.test(pathname)) return {access:'client',response:'json',body:'none',operation:'step-retry'};
    if (reprocess.test(pathname)) return {access:'client',response:'json',body:'json',operation:'reprocess'};
    if (jobAction.test(pathname)) return { access: 'client', response: 'json', body: 'none' };
    if (['/v1/search/text','/v1/search/image','/v1/search/hybrid'].includes(pathname) || rerank.test(pathname)) return { access: 'client', response: 'json', body: 'json', operation:'search' };
    if (pathname === '/v1/uploads') return { access: 'client', response: 'json', body: 'upload' };
  }
  return null;
}
export function isLocalRequest(headers: IncomingMessage['headers'], port: number, method = 'GET'): boolean {
  const host = '127.0.0.1:' + port;
  const origin = 'http://' + host;
  if (headers.host !== host || (headers.origin !== undefined && headers.origin !== origin)) return false;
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
  if (route.operation && ['metadata','search','admin-write','transfer','ops-read','deletion-intent'].includes(route.operation) && query) return reject(400, 'invalid_parameter');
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
  if (route.operation === 'step-retry' || route.operation === 'reprocess') {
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
);
const metadataRefresh = new RegExp('^/v1/jobs/' + uuid + '/metadata/refresh new RegExp('^/v1/jobs/' + uuid + '/(?:retry|cancel)$');
export function classifyGatewayRoute(method: string, pathname: string): GatewayRoute | null {
  if (method === 'GET' || method === 'HEAD') {
    if (pathname === '/health/live' || pathname === '/health/ready') return { access: 'public', response: 'json', body: 'none' };
    if (['/v1/system/health', '/v1/workers', '/v1/system/messaging', '/v1/frontend/diagnostics'].includes(pathname)) return { access: 'admin', response: 'json', body: 'none' };
    if (pathname === '/v1/system/providers') return {access:'admin',response:'json',body:'none',operation:'provider-usage'};
    if (pathname === '/v1/writeback/proposals') return {access:'admin',response:'json',body:'none',operation:'proposal-list'};
    if (pathname === '/v1/writeback/incidents') return {access:'admin',response:'json',body:'none',operation:'incident-list'};
    if (['/v1/system/storage','/v1/writeback/status'].includes(pathname) || proposal.test(pathname)) return {access:'admin',response:'json',body:'none',operation:'ops-read'};
    if (media.test(pathname) || crop.test(pathname)) return { access: 'client', response: 'media', body: 'none' };
    if (method === 'GET' && events.test(pathname)) return { access: 'client', response: 'events', body: 'none' };
    if (client.test(pathname)) return { access: 'client', response: 'json', body: 'none' };
  }
  if (method === 'PATCH' && pathname === '/v1/writeback/settings') return {access:'admin',response:'json',body:'json',operation:'admin-write'};
  if (method === 'DELETE' && metadata.test(pathname)) return {access:'client',response:'json',body:'none',operation:'post-soft-delete'};
  if (method === 'DELETE' && transfer.test(pathname)) return {access:'client',response:'json',body:'none',operation:'transfer'};
  if (method === 'PATCH' && metadata.test(pathname)) return {access:'client',response:'json',body:'json',operation:'metadata'};
  if (method === 'POST') {
    if (deletionIntent.test(pathname)) return {access:'client',response:'json',body:'json',operation:'deletion-intent'};
    if (proposalAction.test(pathname) || incidentAction.test(pathname)) return {access:'admin',response:'json',body:'json',operation:'admin-write'};
    if (transfer.test(pathname)) return {access:'client',response:'json',body:'json',operation:'transfer'};
    if (refresh.test(pathname)) return {access:'client',response:'json',body:'none',operation:'refresh'};
    if (stageRetry.test(pathname)) return {access:'client',response:'json',body:'none',operation:'step-retry'};
    if (reprocess.test(pathname)) return {access:'client',response:'json',body:'json',operation:'reprocess'};
    if (jobAction.test(pathname)) return { access: 'client', response: 'json', body: 'none' };
    if (['/v1/search/text','/v1/search/image','/v1/search/hybrid'].includes(pathname) || rerank.test(pathname)) return { access: 'client', response: 'json', body: 'json', operation:'search' };
    if (pathname === '/v1/uploads') return { access: 'client', response: 'json', body: 'upload' };
  }
  return null;
}
export function isLocalRequest(headers: IncomingMessage['headers'], port: number, method = 'GET'): boolean {
  const host = '127.0.0.1:' + port;
  const origin = 'http://' + host;
  if (headers.host !== host || (headers.origin !== undefined && headers.origin !== origin)) return false;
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
  if (route.operation && ['metadata','search','admin-write','transfer','ops-read','deletion-intent'].includes(route.operation) && query) return reject(400, 'invalid_parameter');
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
  if (route.operation === 'step-retry' || route.operation === 'reprocess') {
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
);
const entitySplit = new RegExp('^/v1/review/entities/' + uuid + '/split new RegExp('^/v1/jobs/' + uuid + '/(?:retry|cancel)$');
export function classifyGatewayRoute(method: string, pathname: string): GatewayRoute | null {
  if (method === 'GET' || method === 'HEAD') {
    if (pathname === '/health/live' || pathname === '/health/ready') return { access: 'public', response: 'json', body: 'none' };
    if (['/v1/system/health', '/v1/workers', '/v1/system/messaging', '/v1/frontend/diagnostics'].includes(pathname)) return { access: 'admin', response: 'json', body: 'none' };
    if (pathname === '/v1/system/providers') return {access:'admin',response:'json',body:'none',operation:'provider-usage'};
    if (pathname === '/v1/writeback/proposals') return {access:'admin',response:'json',body:'none',operation:'proposal-list'};
    if (pathname === '/v1/writeback/incidents') return {access:'admin',response:'json',body:'none',operation:'incident-list'};
    if (['/v1/system/storage','/v1/writeback/status'].includes(pathname) || proposal.test(pathname)) return {access:'admin',response:'json',body:'none',operation:'ops-read'};
    if (media.test(pathname) || crop.test(pathname)) return { access: 'client', response: 'media', body: 'none' };
    if (method === 'GET' && events.test(pathname)) return { access: 'client', response: 'events', body: 'none' };
    if (client.test(pathname)) return { access: 'client', response: 'json', body: 'none' };
  }
  if (method === 'PATCH' && pathname === '/v1/writeback/settings') return {access:'admin',response:'json',body:'json',operation:'admin-write'};
  if (method === 'DELETE' && metadata.test(pathname)) return {access:'client',response:'json',body:'none',operation:'post-soft-delete'};
  if (method === 'DELETE' && transfer.test(pathname)) return {access:'client',response:'json',body:'none',operation:'transfer'};
  if (method === 'PATCH' && metadata.test(pathname)) return {access:'client',response:'json',body:'json',operation:'metadata'};
  if (method === 'POST') {
    if (deletionIntent.test(pathname)) return {access:'client',response:'json',body:'json',operation:'deletion-intent'};
    if (proposalAction.test(pathname) || incidentAction.test(pathname)) return {access:'admin',response:'json',body:'json',operation:'admin-write'};
    if (transfer.test(pathname)) return {access:'client',response:'json',body:'json',operation:'transfer'};
    if (refresh.test(pathname)) return {access:'client',response:'json',body:'none',operation:'refresh'};
    if (stageRetry.test(pathname)) return {access:'client',response:'json',body:'none',operation:'step-retry'};
    if (reprocess.test(pathname)) return {access:'client',response:'json',body:'json',operation:'reprocess'};
    if (jobAction.test(pathname)) return { access: 'client', response: 'json', body: 'none' };
    if (['/v1/search/text','/v1/search/image','/v1/search/hybrid'].includes(pathname) || rerank.test(pathname)) return { access: 'client', response: 'json', body: 'json', operation:'search' };
    if (pathname === '/v1/uploads') return { access: 'client', response: 'json', body: 'upload' };
  }
  return null;
}
export function isLocalRequest(headers: IncomingMessage['headers'], port: number, method = 'GET'): boolean {
  const host = '127.0.0.1:' + port;
  const origin = 'http://' + host;
  if (headers.host !== host || (headers.origin !== undefined && headers.origin !== origin)) return false;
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
  if (route.operation && ['metadata','search','admin-write','transfer','ops-read','deletion-intent'].includes(route.operation) && query) return reject(400, 'invalid_parameter');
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
  if (route.operation === 'step-retry' || route.operation === 'reprocess') {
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
);
const assetLifecycle = new RegExp('^/v1/assets/' + uuid + '/lifecycle new RegExp('^/v1/jobs/' + uuid + '/(?:retry|cancel)$');
export function classifyGatewayRoute(method: string, pathname: string): GatewayRoute | null {
  if (method === 'GET' || method === 'HEAD') {
    if (pathname === '/health/live' || pathname === '/health/ready') return { access: 'public', response: 'json', body: 'none' };
    if (['/v1/system/health', '/v1/workers', '/v1/system/messaging', '/v1/frontend/diagnostics'].includes(pathname)) return { access: 'admin', response: 'json', body: 'none' };
    if (pathname === '/v1/system/providers') return {access:'admin',response:'json',body:'none',operation:'provider-usage'};
    if (pathname === '/v1/writeback/proposals') return {access:'admin',response:'json',body:'none',operation:'proposal-list'};
    if (pathname === '/v1/writeback/incidents') return {access:'admin',response:'json',body:'none',operation:'incident-list'};
    if (['/v1/system/storage','/v1/writeback/status'].includes(pathname) || proposal.test(pathname)) return {access:'admin',response:'json',body:'none',operation:'ops-read'};
    if (media.test(pathname) || crop.test(pathname)) return { access: 'client', response: 'media', body: 'none' };
    if (method === 'GET' && events.test(pathname)) return { access: 'client', response: 'events', body: 'none' };
    if (client.test(pathname)) return { access: 'client', response: 'json', body: 'none' };
  }
  if (method === 'PATCH' && pathname === '/v1/writeback/settings') return {access:'admin',response:'json',body:'json',operation:'admin-write'};
  if (method === 'DELETE' && metadata.test(pathname)) return {access:'client',response:'json',body:'none',operation:'post-soft-delete'};
  if (method === 'DELETE' && transfer.test(pathname)) return {access:'client',response:'json',body:'none',operation:'transfer'};
  if (method === 'PATCH' && metadata.test(pathname)) return {access:'client',response:'json',body:'json',operation:'metadata'};
  if (method === 'POST') {
    if (deletionIntent.test(pathname)) return {access:'client',response:'json',body:'json',operation:'deletion-intent'};
    if (proposalAction.test(pathname) || incidentAction.test(pathname)) return {access:'admin',response:'json',body:'json',operation:'admin-write'};
    if (transfer.test(pathname)) return {access:'client',response:'json',body:'json',operation:'transfer'};
    if (refresh.test(pathname)) return {access:'client',response:'json',body:'none',operation:'refresh'};
    if (stageRetry.test(pathname)) return {access:'client',response:'json',body:'none',operation:'step-retry'};
    if (reprocess.test(pathname)) return {access:'client',response:'json',body:'json',operation:'reprocess'};
    if (jobAction.test(pathname)) return { access: 'client', response: 'json', body: 'none' };
    if (['/v1/search/text','/v1/search/image','/v1/search/hybrid'].includes(pathname) || rerank.test(pathname)) return { access: 'client', response: 'json', body: 'json', operation:'search' };
    if (pathname === '/v1/uploads') return { access: 'client', response: 'json', body: 'upload' };
  }
  return null;
}
export function isLocalRequest(headers: IncomingMessage['headers'], port: number, method = 'GET'): boolean {
  const host = '127.0.0.1:' + port;
  const origin = 'http://' + host;
  if (headers.host !== host || (headers.origin !== undefined && headers.origin !== origin)) return false;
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
  if (route.operation && ['metadata','search','admin-write','transfer','ops-read','deletion-intent'].includes(route.operation) && query) return reject(400, 'invalid_parameter');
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
  if (route.operation === 'step-retry' || route.operation === 'reprocess') {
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
);
const writebackPlan = new RegExp('^/v1/assets/' + uuid + '/writeback/plan new RegExp('^/v1/jobs/' + uuid + '/(?:retry|cancel)$');
export function classifyGatewayRoute(method: string, pathname: string): GatewayRoute | null {
  if (method === 'GET' || method === 'HEAD') {
    if (pathname === '/health/live' || pathname === '/health/ready') return { access: 'public', response: 'json', body: 'none' };
    if (['/v1/system/health', '/v1/workers', '/v1/system/messaging', '/v1/frontend/diagnostics'].includes(pathname)) return { access: 'admin', response: 'json', body: 'none' };
    if (pathname === '/v1/system/providers') return {access:'admin',response:'json',body:'none',operation:'provider-usage'};
    if (pathname === '/v1/writeback/proposals') return {access:'admin',response:'json',body:'none',operation:'proposal-list'};
    if (pathname === '/v1/writeback/incidents') return {access:'admin',response:'json',body:'none',operation:'incident-list'};
    if (['/v1/system/storage','/v1/writeback/status'].includes(pathname) || proposal.test(pathname)) return {access:'admin',response:'json',body:'none',operation:'ops-read'};
    if (media.test(pathname) || crop.test(pathname)) return { access: 'client', response: 'media', body: 'none' };
    if (method === 'GET' && events.test(pathname)) return { access: 'client', response: 'events', body: 'none' };
    if (client.test(pathname)) return { access: 'client', response: 'json', body: 'none' };
  }
  if (method === 'PATCH' && pathname === '/v1/writeback/settings') return {access:'admin',response:'json',body:'json',operation:'admin-write'};
  if (method === 'DELETE' && metadata.test(pathname)) return {access:'client',response:'json',body:'none',operation:'post-soft-delete'};
  if (method === 'DELETE' && transfer.test(pathname)) return {access:'client',response:'json',body:'none',operation:'transfer'};
  if (method === 'PATCH' && metadata.test(pathname)) return {access:'client',response:'json',body:'json',operation:'metadata'};
  if (method === 'POST') {
    if (deletionIntent.test(pathname)) return {access:'client',response:'json',body:'json',operation:'deletion-intent'};
    if (proposalAction.test(pathname) || incidentAction.test(pathname)) return {access:'admin',response:'json',body:'json',operation:'admin-write'};
    if (transfer.test(pathname)) return {access:'client',response:'json',body:'json',operation:'transfer'};
    if (refresh.test(pathname)) return {access:'client',response:'json',body:'none',operation:'refresh'};
    if (stageRetry.test(pathname)) return {access:'client',response:'json',body:'none',operation:'step-retry'};
    if (reprocess.test(pathname)) return {access:'client',response:'json',body:'json',operation:'reprocess'};
    if (jobAction.test(pathname)) return { access: 'client', response: 'json', body: 'none' };
    if (['/v1/search/text','/v1/search/image','/v1/search/hybrid'].includes(pathname) || rerank.test(pathname)) return { access: 'client', response: 'json', body: 'json', operation:'search' };
    if (pathname === '/v1/uploads') return { access: 'client', response: 'json', body: 'upload' };
  }
  return null;
}
export function isLocalRequest(headers: IncomingMessage['headers'], port: number, method = 'GET'): boolean {
  const host = '127.0.0.1:' + port;
  const origin = 'http://' + host;
  if (headers.host !== host || (headers.origin !== undefined && headers.origin !== origin)) return false;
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
  if (route.operation && ['metadata','search','admin-write','transfer','ops-read','deletion-intent'].includes(route.operation) && query) return reject(400, 'invalid_parameter');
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
  if (route.operation === 'step-retry' || route.operation === 'reprocess') {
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
);
const humanObservation = new RegExp('^/v1/assets/' + uuid + '/observations new RegExp('^/v1/jobs/' + uuid + '/(?:retry|cancel)$');
export function classifyGatewayRoute(method: string, pathname: string): GatewayRoute | null {
  if (method === 'GET' || method === 'HEAD') {
    if (pathname === '/health/live' || pathname === '/health/ready') return { access: 'public', response: 'json', body: 'none' };
    if (['/v1/system/health', '/v1/workers', '/v1/system/messaging', '/v1/frontend/diagnostics'].includes(pathname)) return { access: 'admin', response: 'json', body: 'none' };
    if (pathname === '/v1/system/providers') return {access:'admin',response:'json',body:'none',operation:'provider-usage'};
    if (pathname === '/v1/writeback/proposals') return {access:'admin',response:'json',body:'none',operation:'proposal-list'};
    if (pathname === '/v1/writeback/incidents') return {access:'admin',response:'json',body:'none',operation:'incident-list'};
    if (['/v1/system/storage','/v1/writeback/status'].includes(pathname) || proposal.test(pathname)) return {access:'admin',response:'json',body:'none',operation:'ops-read'};
    if (media.test(pathname) || crop.test(pathname)) return { access: 'client', response: 'media', body: 'none' };
    if (method === 'GET' && events.test(pathname)) return { access: 'client', response: 'events', body: 'none' };
    if (client.test(pathname)) return { access: 'client', response: 'json', body: 'none' };
  }
  if (method === 'PATCH' && pathname === '/v1/writeback/settings') return {access:'admin',response:'json',body:'json',operation:'admin-write'};
  if (method === 'DELETE' && metadata.test(pathname)) return {access:'client',response:'json',body:'none',operation:'post-soft-delete'};
  if (method === 'DELETE' && transfer.test(pathname)) return {access:'client',response:'json',body:'none',operation:'transfer'};
  if (method === 'PATCH' && metadata.test(pathname)) return {access:'client',response:'json',body:'json',operation:'metadata'};
  if (method === 'POST') {
    if (deletionIntent.test(pathname)) return {access:'client',response:'json',body:'json',operation:'deletion-intent'};
    if (proposalAction.test(pathname) || incidentAction.test(pathname)) return {access:'admin',response:'json',body:'json',operation:'admin-write'};
    if (transfer.test(pathname)) return {access:'client',response:'json',body:'json',operation:'transfer'};
    if (refresh.test(pathname)) return {access:'client',response:'json',body:'none',operation:'refresh'};
    if (stageRetry.test(pathname)) return {access:'client',response:'json',body:'none',operation:'step-retry'};
    if (reprocess.test(pathname)) return {access:'client',response:'json',body:'json',operation:'reprocess'};
    if (jobAction.test(pathname)) return { access: 'client', response: 'json', body: 'none' };
    if (['/v1/search/text','/v1/search/image','/v1/search/hybrid'].includes(pathname) || rerank.test(pathname)) return { access: 'client', response: 'json', body: 'json', operation:'search' };
    if (pathname === '/v1/uploads') return { access: 'client', response: 'json', body: 'upload' };
  }
  return null;
}
export function isLocalRequest(headers: IncomingMessage['headers'], port: number, method = 'GET'): boolean {
  const host = '127.0.0.1:' + port;
  const origin = 'http://' + host;
  if (headers.host !== host || (headers.origin !== undefined && headers.origin !== origin)) return false;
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
  if (route.operation && ['metadata','search','admin-write','transfer','ops-read','deletion-intent'].includes(route.operation) && query) return reject(400, 'invalid_parameter');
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
  if (route.operation === 'step-retry' || route.operation === 'reprocess') {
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
);
const snapshotRebuild = new RegExp('^/v1/assets/' + uuid + '/snapshot/rebuild new RegExp('^/v1/jobs/' + uuid + '/(?:retry|cancel)$');
export function classifyGatewayRoute(method: string, pathname: string): GatewayRoute | null {
  if (method === 'GET' || method === 'HEAD') {
    if (pathname === '/health/live' || pathname === '/health/ready') return { access: 'public', response: 'json', body: 'none' };
    if (['/v1/system/health', '/v1/workers', '/v1/system/messaging', '/v1/frontend/diagnostics'].includes(pathname)) return { access: 'admin', response: 'json', body: 'none' };
    if (pathname === '/v1/system/providers') return {access:'admin',response:'json',body:'none',operation:'provider-usage'};
    if (pathname === '/v1/writeback/proposals') return {access:'admin',response:'json',body:'none',operation:'proposal-list'};
    if (pathname === '/v1/writeback/incidents') return {access:'admin',response:'json',body:'none',operation:'incident-list'};
    if (['/v1/system/storage','/v1/writeback/status'].includes(pathname) || proposal.test(pathname)) return {access:'admin',response:'json',body:'none',operation:'ops-read'};
    if (media.test(pathname) || crop.test(pathname)) return { access: 'client', response: 'media', body: 'none' };
    if (method === 'GET' && events.test(pathname)) return { access: 'client', response: 'events', body: 'none' };
    if (client.test(pathname)) return { access: 'client', response: 'json', body: 'none' };
  }
  if (method === 'PATCH' && pathname === '/v1/writeback/settings') return {access:'admin',response:'json',body:'json',operation:'admin-write'};
  if (method === 'DELETE' && metadata.test(pathname)) return {access:'client',response:'json',body:'none',operation:'post-soft-delete'};
  if (method === 'DELETE' && transfer.test(pathname)) return {access:'client',response:'json',body:'none',operation:'transfer'};
  if (method === 'PATCH' && metadata.test(pathname)) return {access:'client',response:'json',body:'json',operation:'metadata'};
  if (method === 'POST') {
    if (deletionIntent.test(pathname)) return {access:'client',response:'json',body:'json',operation:'deletion-intent'};
    if (proposalAction.test(pathname) || incidentAction.test(pathname)) return {access:'admin',response:'json',body:'json',operation:'admin-write'};
    if (transfer.test(pathname)) return {access:'client',response:'json',body:'json',operation:'transfer'};
    if (refresh.test(pathname)) return {access:'client',response:'json',body:'none',operation:'refresh'};
    if (stageRetry.test(pathname)) return {access:'client',response:'json',body:'none',operation:'step-retry'};
    if (reprocess.test(pathname)) return {access:'client',response:'json',body:'json',operation:'reprocess'};
    if (jobAction.test(pathname)) return { access: 'client', response: 'json', body: 'none' };
    if (['/v1/search/text','/v1/search/image','/v1/search/hybrid'].includes(pathname) || rerank.test(pathname)) return { access: 'client', response: 'json', body: 'json', operation:'search' };
    if (pathname === '/v1/uploads') return { access: 'client', response: 'json', body: 'upload' };
  }
  return null;
}
export function isLocalRequest(headers: IncomingMessage['headers'], port: number, method = 'GET'): boolean {
  const host = '127.0.0.1:' + port;
  const origin = 'http://' + host;
  if (headers.host !== host || (headers.origin !== undefined && headers.origin !== origin)) return false;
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
  if (route.operation && ['metadata','search','admin-write','transfer','ops-read','deletion-intent'].includes(route.operation) && query) return reject(400, 'invalid_parameter');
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
  if (route.operation === 'step-retry' || route.operation === 'reprocess') {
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
);
const favoritedBy = new RegExp('^/v1/booru/posts/' + post + '/favorites new RegExp('^/v1/jobs/' + uuid + '/(?:retry|cancel)$');
export function classifyGatewayRoute(method: string, pathname: string): GatewayRoute | null {
  if (method === 'GET' || method === 'HEAD') {
    if (pathname === '/health/live' || pathname === '/health/ready') return { access: 'public', response: 'json', body: 'none' };
    if (['/v1/system/health', '/v1/workers', '/v1/system/messaging', '/v1/frontend/diagnostics'].includes(pathname)) return { access: 'admin', response: 'json', body: 'none' };
    if (pathname === '/v1/system/providers') return {access:'admin',response:'json',body:'none',operation:'provider-usage'};
    if (pathname === '/v1/writeback/proposals') return {access:'admin',response:'json',body:'none',operation:'proposal-list'};
    if (pathname === '/v1/writeback/incidents') return {access:'admin',response:'json',body:'none',operation:'incident-list'};
    if (['/v1/system/storage','/v1/writeback/status'].includes(pathname) || proposal.test(pathname)) return {access:'admin',response:'json',body:'none',operation:'ops-read'};
    if (media.test(pathname) || crop.test(pathname)) return { access: 'client', response: 'media', body: 'none' };
    if (method === 'GET' && events.test(pathname)) return { access: 'client', response: 'events', body: 'none' };
    if (client.test(pathname)) return { access: 'client', response: 'json', body: 'none' };
  }
  if (method === 'PATCH' && pathname === '/v1/writeback/settings') return {access:'admin',response:'json',body:'json',operation:'admin-write'};
  if (method === 'DELETE' && metadata.test(pathname)) return {access:'client',response:'json',body:'none',operation:'post-soft-delete'};
  if (method === 'DELETE' && transfer.test(pathname)) return {access:'client',response:'json',body:'none',operation:'transfer'};
  if (method === 'PATCH' && metadata.test(pathname)) return {access:'client',response:'json',body:'json',operation:'metadata'};
  if (method === 'POST') {
    if (deletionIntent.test(pathname)) return {access:'client',response:'json',body:'json',operation:'deletion-intent'};
    if (proposalAction.test(pathname) || incidentAction.test(pathname)) return {access:'admin',response:'json',body:'json',operation:'admin-write'};
    if (transfer.test(pathname)) return {access:'client',response:'json',body:'json',operation:'transfer'};
    if (refresh.test(pathname)) return {access:'client',response:'json',body:'none',operation:'refresh'};
    if (stageRetry.test(pathname)) return {access:'client',response:'json',body:'none',operation:'step-retry'};
    if (reprocess.test(pathname)) return {access:'client',response:'json',body:'json',operation:'reprocess'};
    if (jobAction.test(pathname)) return { access: 'client', response: 'json', body: 'none' };
    if (['/v1/search/text','/v1/search/image','/v1/search/hybrid'].includes(pathname) || rerank.test(pathname)) return { access: 'client', response: 'json', body: 'json', operation:'search' };
    if (pathname === '/v1/uploads') return { access: 'client', response: 'json', body: 'upload' };
  }
  return null;
}
export function isLocalRequest(headers: IncomingMessage['headers'], port: number, method = 'GET'): boolean {
  const host = '127.0.0.1:' + port;
  const origin = 'http://' + host;
  if (headers.host !== host || (headers.origin !== undefined && headers.origin !== origin)) return false;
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
  if (route.operation && ['metadata','search','admin-write','transfer','ops-read','deletion-intent'].includes(route.operation) && query) return reject(400, 'invalid_parameter');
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
  if (route.operation === 'step-retry' || route.operation === 'reprocess') {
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
);
const jobAction = new RegExp('^/v1/jobs/' + uuid + '/(?:retry|cancel)$');
export function classifyGatewayRoute(method: string, pathname: string): GatewayRoute | null {
  if (method === 'GET' || method === 'HEAD') {
    if (pathname === '/health/live' || pathname === '/health/ready') return { access: 'public', response: 'json', body: 'none' };
    if (['/v1/system/health', '/v1/workers', '/v1/system/messaging', '/v1/frontend/diagnostics'].includes(pathname)) return { access: 'admin', response: 'json', body: 'none' };
    if (pathname === '/v1/system/providers') return {access:'admin',response:'json',body:'none',operation:'provider-usage'};
    if (pathname === '/v1/writeback/proposals') return {access:'admin',response:'json',body:'none',operation:'proposal-list'};
    if (pathname === '/v1/writeback/incidents') return {access:'admin',response:'json',body:'none',operation:'incident-list'};
    if (['/v1/system/storage','/v1/writeback/status'].includes(pathname) || proposal.test(pathname)) return {access:'admin',response:'json',body:'none',operation:'ops-read'};
    if (media.test(pathname) || crop.test(pathname)) return { access: 'client', response: 'media', body: 'none' };
    if (method === 'GET' && events.test(pathname)) return { access: 'client', response: 'events', body: 'none' };
    if (client.test(pathname)) return { access: 'client', response: 'json', body: 'none' };
  }
  if (method === 'PATCH' && pathname === '/v1/writeback/settings') return {access:'admin',response:'json',body:'json',operation:'admin-write'};
  if (method === 'DELETE' && metadata.test(pathname)) return {access:'client',response:'json',body:'none',operation:'post-soft-delete'};
  if (method === 'DELETE' && transfer.test(pathname)) return {access:'client',response:'json',body:'none',operation:'transfer'};
  if (method === 'PATCH' && metadata.test(pathname)) return {access:'client',response:'json',body:'json',operation:'metadata'};
  if (method === 'POST') {
    if (deletionIntent.test(pathname)) return {access:'client',response:'json',body:'json',operation:'deletion-intent'};
    if (proposalAction.test(pathname) || incidentAction.test(pathname)) return {access:'admin',response:'json',body:'json',operation:'admin-write'};
    if (transfer.test(pathname)) return {access:'client',response:'json',body:'json',operation:'transfer'};
    if (refresh.test(pathname)) return {access:'client',response:'json',body:'none',operation:'refresh'};
    if (stageRetry.test(pathname)) return {access:'client',response:'json',body:'none',operation:'step-retry'};
    if (reprocess.test(pathname)) return {access:'client',response:'json',body:'json',operation:'reprocess'};
    if (jobAction.test(pathname)) return { access: 'client', response: 'json', body: 'none' };
    if (['/v1/search/text','/v1/search/image','/v1/search/hybrid'].includes(pathname) || rerank.test(pathname)) return { access: 'client', response: 'json', body: 'json', operation:'search' };
    if (pathname === '/v1/uploads') return { access: 'client', response: 'json', body: 'upload' };
  }
  return null;
}
export function isLocalRequest(headers: IncomingMessage['headers'], port: number, method = 'GET'): boolean {
  const host = '127.0.0.1:' + port;
  const origin = 'http://' + host;
  if (headers.host !== host || (headers.origin !== undefined && headers.origin !== origin)) return false;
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
  if (route.operation && ['metadata','search','admin-write','transfer','ops-read','deletion-intent'].includes(route.operation) && query) return reject(400, 'invalid_parameter');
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
  if (route.operation === 'step-retry' || route.operation === 'reprocess') {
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
