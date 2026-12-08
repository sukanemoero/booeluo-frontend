import type { IncomingMessage } from 'node:http';
import { isUploadPlan, usesAI } from '../src/core/upload-plans.ts';
export type GatewayRoute = Readonly<{
  access: 'public' | 'client' | 'admin';
  response: 'json' | 'media' | 'events';
  body: 'none' | 'json' | 'upload';
  operation?: 'metadata' | 'search' | 'refresh';
}>;
const post = '[1-9][0-9]{0,15}';
const uuid = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const crop = new RegExp('^/v1/regions/' + uuid + '/crop$');
const metadata = new RegExp('^/v1/booru/posts/' + post + '$');
const refresh = new RegExp('^/v1/assets/' + uuid + '/analysis/refresh$');
const rerank = new RegExp('^/v1/search/sets/' + uuid + '/rerank$');
const media = new RegExp('^/v1/(?:booru/posts/' + post + '|assets/' + uuid + ')/media/(?:original|sample|preview)$');
const client = new RegExp('^/v1/(?:booru(?:/posts(?:/' + post + ')?|/tags|/pools(?:/' + post + ')?)?|assets/' + uuid + '(?:/observations|/snapshot|/regions|/comparisons|/transfer-approval)?|jobs(?:/' + uuid + '(?:/failures)?)?|uploads|search/spaces|search/sets/' + uuid + '|system/ai)$');
const events = new RegExp('^/v1/jobs/' + uuid + '/events$');
const jobAction = new RegExp('^/v1/jobs/' + uuid + '/(?:retry|cancel)$');
export function classifyGatewayRoute(method: string, pathname: string): GatewayRoute | null {
  if (method === 'GET' || method === 'HEAD') {
    if (pathname === '/health/live' || pathname === '/health/ready') return { access: 'public', response: 'json', body: 'none' };
    if (['/v1/system/health', '/v1/workers', '/v1/system/messaging', '/v1/frontend/diagnostics'].includes(pathname)) return { access: 'admin', response: 'json', body: 'none' };
    if (media.test(pathname) || crop.test(pathname)) return { access: 'client', response: 'media', body: 'none' };
    if (method === 'GET' && events.test(pathname)) return { access: 'client', response: 'events', body: 'none' };
    if (client.test(pathname)) return { access: 'client', response: 'json', body: 'none' };
  }
  if (method === 'PATCH' && metadata.test(pathname)) return {access:'client',response:'json',body:'json',operation:'metadata'};
  if (method === 'POST') {
    if (refresh.test(pathname)) return {access:'client',response:'json',body:'none',operation:'refresh'};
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
  if ((route.operation === 'metadata' || route.operation === 'search') && query) return reject(400, 'invalid_parameter');
  if (route.operation === 'refresh') {
    const params = new URLSearchParams(query); const plan=params.get('plan');
    if ([...params.keys()].some(k=>k!=='plan') || params.getAll('plan').length!==1 || !['p2-semantic-v3-refresh','p2-semantic-v4-refresh','p2-semantic-v5-refresh'].includes(plan??'')) return reject(400,'invalid_refresh_plan');
    const key=headers['idempotency-key'];
    if (typeof key!=='string'||! /^[A-Za-z0-9._-]{1,128}$/.test(key)) return reject(400,'invalid_idempotency_key');
    if (rawLength !== undefined && rawLength !== '0') return reject(400,'unexpected_body');
    return {ok:true,headers:{'Idempotency-Key':key}};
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
    if (type !== 'application/json') return reject(415, 'unsupported_media_type');
    return { ok: true, headers: { 'Content-Type': type, 'Content-Length': rawLength } };
  }
  if (type !== 'image/jpeg' && type !== 'image/png') return reject(415, 'unsupported_media_type');
  const key = headers['idempotency-key'];
  if (typeof key !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(key)) return reject(400, 'invalid_idempotency_key');
  const params = new URLSearchParams(query);
  if ([...params.keys()].some((k) => k !== 'plan' && k !== 'external_transfer' && k !== 'batch' && k !== 'writeback') || [...params.keys()].some((k) => params.getAll(k).length !== 1)) return reject(400, 'invalid_upload_query');
  const plan = params.get('plan');
  if (!isUploadPlan(plan)) return reject(400, 'invalid_upload_plan');
  if (usesAI(plan) && params.get('external_transfer') !== 'approve') return reject(403, 'transfer_not_approved');
  if (!usesAI(plan) && params.has('external_transfer')) return reject(400, 'unexpected_transfer_approval');
  const writeback = params.get('writeback');
  if (writeback !== null && writeback !== 'false' && writeback !== 'true') return reject(400, 'invalid_writeback');
  const batch = params.get('batch');
  if (batch !== null && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(batch)) return reject(400, 'invalid_batch');
  return { ok: true, headers: { 'Content-Type': type, 'Content-Length': rawLength, 'Idempotency-Key': key } };
}
