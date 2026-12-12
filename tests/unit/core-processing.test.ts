import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { bodyPolicy, classifyGatewayRoute } from '../../scripts/gateway-policy.ts';
import { planSelectable, preferredUploadPlan } from '../../src/core/upload-plans.ts';
import { AppError } from '../../src/core/errors.ts';
import { createHttpClient } from '../../src/infrastructure/http/client.ts';
import { mapUploadPlanCatalog } from '../../src/features/system/ai-catalog.ts';
import { StatusController } from '../../src/features/system/status.ts';
import { mapJob, createLiveJobsAPI } from '../../src/features/jobs/live.ts';
import { createLiveJobEvents } from '../../src/features/jobs/live-events.ts';
import { observeJob } from '../../src/features/jobs/monitor.ts';
import { createLiveUploadAPI } from '../../src/features/upload/live.ts';
import { LiveUploadQueue } from '../../src/features/upload/live-queue.ts';
import { processingTracks, safePreview } from '../../src/features/upload/progress.ts';
import type { UploadIntent } from '../../src/features/upload/contract.ts';
import type { JobEvent, JobStreamStatus } from '../../src/features/jobs/contract.ts';
const jobId = '11111111-1111-4111-8111-111111111111';
const assetId = '22222222-2222-4222-8222-222222222222';
const stepId = '33333333-3333-4333-8333-333333333333';
const stepId2 = '44444444-4444-4444-8444-444444444444';
const rawJob = (seq = 8) => ({ id: jobId, asset: { id: assetId, revision: 1 }, plan_version: 'p2-semantic-v5', state: 'running', last_event_seq: seq, steps: [] });
const catalogFixture = { enabled: true, default_plan: 'p2-semantic-v5', plans: [{ version: 'p1-storage-v2', ai: false, available: true }, { version: 'p2-semantic-v3', ai: true, available: true }, { version: 'p2-semantic-v4', ai: true, available: false, reason: 'private endpoint' }, { version: 'p2-semantic-v5', ai: true, available: true }, { version: 'unknown', ai: true, available: true }] };
async function until(predicate: () => boolean) {
  for (let i = 0; i < 100 && !predicate(); i++) await delay(10);
  assert.ok(predicate(), 'condition timed out');
}
test('safe plan catalog honors the default, disabled AI and unknown plans', () => {
  const catalog = mapUploadPlanCatalog(catalogFixture);
  assert.equal(catalog.plans.length, 4);
  assert.equal(preferredUploadPlan(catalog, true), 'p2-semantic-v5');
  assert.equal(preferredUploadPlan(catalog, false), 'p1-storage-v2');
  assert.equal(planSelectable(catalog, 'p2-semantic-v4', true), false);
  assert.equal(planSelectable(null, 'p2-semantic-v5', true), false);
  assert.equal(planSelectable(null, 'p1-storage-v2', true), true);
  assert.equal(preferredUploadPlan(mapUploadPlanCatalog({ ...catalogFixture, enabled: false }), true), 'p1-storage-v2');
  assert.ok(!JSON.stringify(catalog).includes('private endpoint'));
  assert.throws(() => mapUploadPlanCatalog({ ...catalogFixture, plans: [...catalogFixture.plans, catalogFixture.plans[0]] }));
});
test('failed health observation removes the old plan catalog', async () => {
  const catalog = mapUploadPlanCatalog(catalogFixture);
  let fail = false;
  const controller = new StatusController({ async readHealth() { if (fail) throw new AppError('offline', 'offline'); return { state: 'online', observedAt: 'fixture', services: [], uploadPlans: catalog }; } }, 1000, 'live');
  try { await controller.check(); assert.equal(controller.getSnapshot().uploadPlans, catalog); fail = true; await controller.check(); assert.equal(controller.getSnapshot().uploadPlans, null); }
  finally { controller.dispose(); }
});
test('gateway v4/v5 and writeback use strict upload allowlist; admin mutation keeps admin access', () => {
  const route = classifyGatewayRoute('POST', '/v1/uploads'); assert.ok(route);
  const headers = { 'content-type': 'image/png', 'content-length': '1024', 'idempotency-key': 'fixture' };
  for (const plan of ['p2-semantic-v4', 'p2-semantic-v5']) {
    assert.equal(bodyPolicy(route, headers, `plan=${plan}`).ok, false);
    assert.equal(bodyPolicy(route, headers, `plan=${plan}&external_transfer=approve&writeback=false`).ok, true);
  }
  for (const query of ['plan=p0', 'plan=p2-semantic-v2&external_transfer=approve', 'plan=p1-storage-v2&writeback=false&writeback=true', 'plan=p1-storage-v2&writeback=0', 'plan=p1-storage-v2&admin=true', 'plan=p1-storage-v2&batch=bad%20name']) assert.equal(bodyPolicy(route, headers, query).ok, false);
  assert.equal(classifyGatewayRoute('GET', `/v1/jobs/${jobId}/failures`)?.access, 'client');
  assert.equal(classifyGatewayRoute('POST', `/v1/jobs/${jobId}/failures`), null);
  assert.equal(classifyGatewayRoute('PATCH', '/v1/writeback/settings')?.access, 'admin');
  assert.equal(classifyGatewayRoute('DELETE', '/v1/booru/posts/1')?.operation, 'post-soft-delete');
});
test('bounded wire errors keep code/request ID but never raw messages', async () => {
  const requestId = jobId;
  const client = createHttpClient(async () => new Response(JSON.stringify({ error: { code: 'plan_unavailable', message: 'secret token', request_id: requestId } }), { status: 400, headers: { 'content-type': 'application/json' } }));
  await assert.rejects(client.get('/v1/system/ai'), (e: AppError) => e.backendCode === 'plan_unavailable' && e.requestId === requestId && !e.message.includes('secret token'));
  let calls = 0;
  const uncertain = createHttpClient(async (_url, init) => { calls++; assert.equal(init?.method, 'PATCH'); assert.equal(new Headers(init.headers).get('idempotency-key'), 'same-intent'); return new Response('{"error":{"code":"upstream_error"}}', { status: 502, headers: { 'content-type': 'application/json' } }); });
  await assert.rejects(uncertain.patch('/v1/writeback/settings', { enabled: false }, undefined, { idempotencyKey: 'same-intent' }), { code: 'acceptance_unknown' });
  assert.equal(calls, 1);
});
test('v5 upload keeps approval and opt-out separate, and rejects unconfirmed opt-out', async () => {
  let calls = 0, confirm = true;
  const api = createLiveUploadAPI({ async get() { return {}; } }, { async send(_path, query) { calls++; assert.equal(query?.plan, 'p2-semantic-v5'); assert.equal(query?.external_transfer, 'approve'); assert.equal(query?.writeback, 'false'); return { ...rawJob(), external_transfer: 'approved', ...(confirm ? { writeback_opt_out: true } : {}) }; } });
  const intent: UploadIntent = { idempotencyKey: 'fixture', file: new Blob(['test'], { type: 'image/png' }), contentType: 'image/png', plan: 'p2-semantic-v5', externalTransferApproved: true, writebackOptOut: true };
  await assert.rejects(api.submit({ ...intent, externalTransferApproved: false }, () => {}), { code: 'forbidden' });
  assert.equal(calls, 0);
  assert.equal((await api.submit(intent, () => {})).writebackOptOut, true);
  confirm = false;
  await assert.rejects(api.submit(intent, () => {}), { code: 'acceptance_unknown' });
});
test('upload reconciliation retains the frozen plan, key and opt-out before resending', async () => {
  const intents: UploadIntent[] = []; let lookups = 0;
  const queue = new LiveUploadQueue({ enabled: true, maxConcurrent: 1, maxFilesPerBatch: 5, maxQueueItems: 10, maxFileBytes: 1024, allowedExtensions: ['.png'] }, {
    async submit(intent) { intents.push(intent); if (intents.length === 1) throw new AppError('acceptance_unknown', 'uncertain'); return { idempotencyKey: intent.idempotencyKey, jobId, assetId, revision: 1, plan: intent.plan, state: 'queued', storageState: null, externalTransfer: 'approved', writebackOptOut: true }; },
    async lookupReceipt(key) { lookups++; assert.equal(key, intents[0]?.idempotencyKey); return null; },
    async listReceipts() { return { items: [], total: null, nextCursor: null }; },
  });
  try {
    const file = new File(['fixture'], 'fixture.png', { type: 'image/png' });
    queue.add([file], { tags: '', source: '', analyze: true, plan: 'p2-semantic-v5', externalTransferApproved: true, writebackOptOut: true });
    queue.confirm(queue.getSnapshot().items.filter(i=>i.transfer==='awaiting_confirmation').map(i=>i.id), { tags: '', source: '', analyze: true, plan: 'p2-semantic-v5', externalTransferApproved: true, writebackOptOut: true }, {enabled:true,defaultPlan:null,plans:[{version:'p2-semantic-v5',ai:true,available:true,reason:''}]}, true); await until(() => queue.getSnapshot().items[0]?.transfer === 'transfer_failed');
    const first = queue.getSnapshot().items[0]; assert.ok(first);
    queue.retry(first.id); await until(() => queue.getSnapshot().items[0]?.acceptance === 'staged');
    assert.equal(lookups, 1); assert.equal(intents.length, 2); assert.equal(intents[0], intents[1]); assert.equal(intents[1]?.plan, 'p2-semantic-v5'); assert.equal(intents[1]?.writebackOptOut, true);
    assert.equal(safePreview(queue.getSnapshot().items[0]!), null);
  } finally { queue.dispose(); }
});
test('job projection uses IDs, observed execution and partial outcomes; stale data is unknown', () => {
  const exec = { attempt: 2, phase: 'batch_prepare', phase_event_seq: 7, progress: { unit: 'items', completed: 2, total: 4 }, provider_request_count: 1, provider: { id: jobId, model: 'model-a', state: 'failed', http_status: 404, duration_ms: 82, requested_routing: { only: ['provider-a'], zdr: true }, error: 'secret token' } };
  const job = mapJob({ ...rawJob(), outcome: 'partial', progress: { completed: 2, known: 4, expansion_final: false, state_counts: { failed: 1, succeeded: 1 }, active_step_ids: [stepId] }, diagnostics_status: 'available', steps: [{ id: stepId, name: 'region_analyze', state: 'running', attempt: 2, execution: exec }, { id: stepId2, name: 'region_analyze', state: 'running', attempt: 3, execution: exec }], missing_evidence: ['subject'] });
  assert.equal(job.outcome, 'partial'); assert.equal(job.progress?.expansionFinal, false); assert.equal(job.steps?.[0]?.execution?.progress?.completed, 2); assert.equal(job.steps?.[0]?.execution?.provider?.httpStatus, 404); assert.equal(job.steps?.[1]?.execution, null);
  const tracks = processingTracks({ steps: job.steps ?? [] });
  assert.deepEqual(tracks.map((s) => s.id), [stepId, stepId2]); assert.ok(tracks.every((s) => s.percent === undefined));
  assert.ok(!JSON.stringify(job).includes('secret token'));
  assert.equal(mapJob(rawJob()).progress, null);
  const stale = mapJob({ ...rawJob(), steps: [{ id: stepId, name: 'region_analyze', state: 'running', attempt: 2, execution: { ...exec, phase_event_seq: 9 } }] });
  assert.equal(stale.steps?.[0]?.execution, null);
});
test('failure history keeps structured data only and uses numeric cursor', async () => {
  const api = createLiveJobsAPI({ async get(path, query) { assert.equal(path, `/v1/jobs/${jobId}/failures`); assert.deepEqual(query, { limit: 50, after: 10 }); return { items: [{ id: 11, step_id: stepId, code: 'provider_error', class: 'provider_error', category: 'provider', retryable: true, attempt: 2, next_action: 'retry', message: 'secret token' }], next_after: 11 }; }, async post() { return {}; } });
  const page = await api.listFailures(jobId, { limit: 50, after: 10 }); assert.equal(page.nextAfter, 11); assert.equal(page.items[0]?.stepId, stepId); assert.ok(!JSON.stringify(page).includes('secret token'));
  await assert.rejects(api.listFailures(jobId, { limit: 201 }), { code: 'validation' });
});
test('phase events resume from snapshot and trigger invalidation, not fabricated progress', async () => {
  const seen: JobEvent[] = []; const statuses: JobStreamStatus[] = [];
  const events = createLiveJobEvents({ async read(path, after, _signal, onFrame, onOpen) { assert.equal(path, `/v1/jobs/${jobId}/events`); assert.equal(after, '8'); onOpen(); onFrame({ id: '9', event: 'step.phase_changed', data: JSON.stringify({ job_id: jobId, seq: 9, phase: 'provider_http_exchange' }) }); onFrame({ id: '9', event: 'step.phase_changed', data: JSON.stringify({ job_id: jobId, seq: 9 }) }); onFrame({ id: null, event: 'end', data: '{"last_seq":9}' }); } });
  const stop = events.subscribe({ jobId, afterCursor: '8' }, (e) => seen.push(e), (s) => statuses.push(s));
  try { await until(() => statuses.includes('closed')); assert.deepEqual(seen.map((e) => e.kind), ['changed', 'end']); } finally { stop(); }
});
test('job monitor reads before subscription and coalesces burst invalidations', async () => {
  let reads = 0, subscriptions = 0, cursor = '', fire: (() => void) | undefined;
  const monitor = observeJob({ async getJob() { reads++; return mapJob(rawJob(reads === 1 ? 8 : 11)); } }, { subscribe(scope, onEvent, status) { subscriptions++; assert.equal(reads, 1); assert.equal(scope.afterCursor, '8'); status('connected'); fire = () => onEvent({ jobId, seq: 11, kind: 'changed' }); return () => {}; } }, jobId, (snapshot) => { if (snapshot.job) cursor = snapshot.job.cursor; });
  try { await until(() => subscriptions === 1); assert.ok(fire); fire(); fire(); fire(); await until(() => cursor === '11'); assert.equal(reads, 2); } finally { monitor.dispose(); }
});
