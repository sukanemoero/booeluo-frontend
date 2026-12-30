import test from 'node:test';
import assert from 'node:assert/strict';
import { AuthController, createCoreAccountNameReader, mapAuthSession } from '../../src/features/auth/index.ts';
import { classifyCoreRoute, validateCoreQuery } from '../../scripts/bff/core-policy.ts';
import { createCoreLibraryAPI, createCoreUploadViewer } from '../../src/features/library/core-live.ts';
import { postCursors } from '../../src/features/library/post-cursors.ts';
import { createCoreUploadAPI, LiveUploadQueue } from '../../src/features/upload/index.ts';
import { matchingLocalReceipt, readReceiptJobs, receiptDisplay } from '../../src/features/upload/receipt-view.ts';
import { canClearQueueItem } from '../../src/features/upload/removal-policy.ts';
import { createLiveSystemAPI } from '../../src/features/system/live.ts';

const config = { enabled: true, maxConcurrent: 1, maxFilesPerBatch: 10, maxQueueItems: 20, maxFileBytes: 16777216, allowedExtensions: ['.png'] };
const selection = { tags: '', source: '', analyze: false };
const tick = () => new Promise<void>(resolve => setTimeout(resolve, 0));
const add = (queue: LiveUploadQueue) => {
  queue.add([new File(['fixture'], 'test.png', { type: 'image/png' })], selection);
  const id = queue.getSnapshot().items.at(-1)!.id;
  assert.equal(queue.confirm([id], selection, null, false).confirmed, 1);
  return id;
};
const published = { ingestion_id: 'op-1', post_id: 19, status: 'published', revision: 1 };
const post = { id: 19, file_ext: 'png', width: 3, height: 4, tags: [], rating: 's', status: 'active' };

test('first page omits after, history and viewer follow exact cursors in both directions', async () => {
  const seen: unknown[] = [];
  const api = createCoreLibraryAPI({
    async get(_path, query) {
      seen.push(query);
      return { items: [post], next: '617', collection: 'favorites', sort: 'oldest' };
    },
    async post() { throw Error('unexpected write'); },
  });
  const query = { limit: 20, sort: 'oldest', collection: 'favorites', tags: 'cat' } as const;
  const first = postCursors([]);
  assert.equal(first.current, undefined);
  assert.equal(first.previous, null);
  const page = await api.listPosts(query);
  const second = postCursors([page.nextCursor!]);
  await api.listPosts({ ...query, cursor: second.current! });
  assert.deepEqual(seen, [query, { ...query, after: '617' }]);
  const third = postCursors(['617', '991']);
  assert.equal(third.previous, '617');
  const back = third.viewer(third.previous!);
  assert.equal(back.cursor, '617');
  assert.equal(third.viewer(back.previous!).cursor, undefined);
  assert.equal(third.viewer('1289').cursor, '1289');
  const posts = classifyCoreRoute('GET', '/core/v1/posts');
  assert.equal(posts.kind, 'allow');
  if (posts.kind === 'allow') {
    assert.ok(validateCoreQuery(posts.route, 'collection=favorites&sort=oldest&after=617'));
    assert.ok(!validateCoreQuery(posts.route, 'collection=other'));
    assert.ok(!validateCoreQuery(posts.route, 'sort=random'));
  }
  const old = createCoreLibraryAPI({ async get() { return { items: [post] }; }, async post() {} });
  await assert.rejects(old.listPosts(query), { code: 'unsupported' });
});

test('published native receipt is a clearable Post without a job and merges only by ingestion identity', async t => {
  t.mock.method(globalThis, 'fetch', async (_input: unknown, init: RequestInit) => {
    const key = new Headers(init.headers).get('Idempotency-Key');
    return Response.json({ ...published, idempotency_key: key });
  });
  const api = createCoreUploadAPI({ async get() { return { items: [published] }; } });
  const queue = new LiveUploadQueue(config, api);
  t.after(() => queue.dispose());
  add(queue);
  await tick();
  const item = queue.getSnapshot().items[0]!;
  assert.equal(item.followState, 'observed');
  assert.ok(canClearQueueItem(item));
  const history = (await api.listReceipts({ limit: 50 })).items[0]!;
  assert.notEqual(item.idempotencyKey, history.idempotencyKey);
  assert.equal(matchingLocalReceipt(history, [item]), item);
  assert.equal(matchingLocalReceipt({ ...history, ingestionId: 'different' }, [item]), undefined);
  assert.deepEqual(receiptDisplay(history).post, { instanceId: 'core', postId: '19' });
  assert.deepEqual(item.post, receiptDisplay(history).post);
  let reads = 0;
  await readReceiptJobs([history], async () => { reads++; throw Error(); }, new AbortController().signal, () => {});
  assert.equal(reads, 0);
  const reader = createCoreUploadViewer(createCoreLibraryAPI({
    async get(path) { assert.equal(path, '/core/v1/posts/19'); return post; }, async post() {},
  }));
  const image = await reader('19', 1, 'row', new AbortController().signal);
  assert.equal(image.preview, '/core/v1/posts/19/preview');
  assert.equal(image.original, undefined);
  queue.clearInactive();
  assert.equal(queue.getSnapshot().items.length, 0);
});

test('unknown Core admission cannot resend on pending, missing or late receipt', async t => {
  let sends = 0, step = 0;
  t.mock.method(globalThis, 'fetch', async () => { sends++; return Response.json({}, { status: 503 }); });
  const api = createCoreUploadAPI({ async get(_path, query) {
    const idempotency_key = query?.idempotency_key;
    step++;
    if (step === 1) return { items: [{ ingestion_id: 'op-1', status: 'pending', idempotency_key }] };
    if (step === 2) return { items: [] };
    return { items: [{ ...published, idempotency_key }] };
  } });
  const queue = new LiveUploadQueue(config, api);
  t.after(() => queue.dispose());
  const id = add(queue);
  await tick();
  for (const expected of ['acceptance_unknown', 'acceptance_unknown', 'staged']) {
    queue.retry(id);
    await tick();
    const item = queue.getSnapshot().items[0]!;
    assert.equal(item.acceptance, expected);
    assert.equal(canClearQueueItem(item), expected === 'staged');
    assert.equal(sends, 1);
  }
  assert.equal(step, 3);
});

test('cancel aborts HTTP, reconciles a late publication, and never cancels a missing job', async t => {
  let aborted = false;
  t.mock.method(globalThis, 'fetch', (_input: unknown, init: RequestInit) => new Promise((_resolve, reject) => {
    init.signal!.addEventListener('abort', () => { aborted = true; reject(new DOMException('', 'AbortError')); });
  }));
  const queue = new LiveUploadQueue(config, createCoreUploadAPI({
    async get(_path, query) { return { items: [{ ...published, idempotency_key: query?.idempotency_key }] }; },
  }));
  t.after(() => queue.dispose());
  queue.cancel(add(queue));
  await tick();
  assert.ok(aborted);
  const item = queue.getSnapshot().items[0]!;
  assert.equal(item.cancellation, 'finished');
  assert.ok(canClearQueueItem(item));
});

test('session reset aborts active dispatch, drops paused files and ignores late responses', async t => {
  let finish!: () => void;
  let signal: AbortSignal | null | undefined;
  t.mock.method(globalThis, 'fetch', (_input: unknown, init: RequestInit) => new Promise(resolve => {
    signal = init.signal;
    finish = () => resolve(Response.json({ ...published, idempotency_key: new Headers(init.headers).get('Idempotency-Key') }));
  }));
  const queue = new LiveUploadQueue(config, createCoreUploadAPI({ async get() { throw Error(); } }));
  t.after(() => queue.dispose());
  const active = add(queue);
  queue.setPaused(true);
  add(queue);
  queue.clearSession();
  assert.ok(signal?.aborted);
  assert.deepEqual(queue.getSnapshot(), { items: [], paused: false });
  finish();
  await tick();
  assert.equal(queue.getSnapshot().items.length, 0);
  queue.setPaused(true);
  assert.notEqual(add(queue), active);
  assert.equal(queue.getSnapshot().items[0]?.transfer, 'paused');
});

test('integrated status reads Core and honors configured roles, including real outages', async () => {
  const backendRoles = ['api', 'coordinator', 'outbox', 'worker-vision'];
  let ready = true;
  let ingestion: Record<string, unknown> = { ingestion: true };
  const calls = new Set<string>();
  const api = createLiveSystemAPI({ async get(path) {
    calls.add(path);
    if (path === '/core/v1/posts') return { items: [] };
    if (path === '/core/v1/readiness') return { registry: true, ...ingestion };
    if (path === '/health/live') return { status: 'ok' };
    if (path === '/health/ready') return { status: 'ready' };
    if (path === '/v1/system/ai') return { enabled: false, capabilities: [], plans: [] };
    if (path === '/v1/system/health') return { status: 'ok',
      roles: backendRoles.slice(0, ready ? 4 : 3).map(role => ({ role, ready_instances: 1, status: 'ok', instances: [] })) };
    if (path === '/v1/frontend/readiness') {
      const peer = { state: 'online', reason: 'ready' };
      return { core: peer, backend: peer, security: peer };
    }
    throw Error('optional probe');
  } }, 1000, { coreConfigured: true, backendRoles });
  assert.equal((await api.readHealth()).state, 'online');
  assert.ok(!calls.has('/v1/booru/posts'));
  ingestion = { ingestion: false, ingestion_enabled: false };
  const disabled = await api.readHealth();
  assert.equal(disabled.state, 'online');
  assert.equal(disabled.services.find(s => s.id === 'scanner')?.state, 'disabled');
  ready = false;
  assert.equal((await api.readHealth()).state, 'degraded');
  ready = true;
  for (const sample of [{ ingestion: true, ingestion_enabled: false }, { ingestion: false, ingestion_enabled: '0' }]) {
    ingestion = sample;
    const inconsistent = await api.readHealth();
    assert.equal(inconsistent.services.find(s => s.id === 'scanner')?.state, 'unknown');
    assert.equal(inconsistent.state, 'degraded');
  }
  ingestion = { ingestion: false };
  assert.equal((await api.readHealth()).state, 'degraded');
  ingestion = { ingestion: false, ingestion_enabled: true };
  assert.equal((await api.readHealth()).state, 'degraded');
  ready = false;
  const degraded = await api.readHealth();
  assert.equal(degraded.state, 'degraded');
  assert.equal(degraded.services.find(s => s.id === 'scanner')?.state, 'degraded');
  assert.equal(degraded.services.find(s => s.id === 'workers')?.reason, 'required_roles_missing');
});

test('explicit opt-out stops queued file transmission without disabling receipt reads', async t => {
  const sent = t.mock.method(globalThis, 'fetch', async () => { throw Error('unexpected transmission'); });
  let disabled = false;
  const api = createCoreUploadAPI({ async get() { return { items: [published] }; } }, {}, () => disabled);
  const queue = new LiveUploadQueue(config, api);
  t.after(() => queue.dispose());
  queue.setPaused(true);
  add(queue);
  disabled = true;
  queue.setPaused(false);
  await tick();
  assert.equal(sent.mock.callCount(), 0);
  assert.equal(queue.getSnapshot().items[0]?.acceptance, 'not_accepted');
  assert.equal((await api.listReceipts({ limit: 50 })).items[0]?.resolvedAssetId, '19');
});

test('receipt paging is bounded and cannot be mixed with exact key reconciliation', async () => {
  const cursor = 'e0d72056-f11e-4606-a187-4d2ede6e2f1a';
  const route = classifyCoreRoute('GET', '/core/v1/ingestions');
  assert.equal(route.kind, 'allow');
  if (route.kind !== 'allow') return;
  assert.ok(validateCoreQuery(route.route, 'before=' + cursor + '&limit=50'));
  for (const query of ['limit=51', 'limit=0', 'before=x', 'before=' + cursor + '&idempotency_key=a', 'limit=1&limit=2']) {
    assert.equal(validateCoreQuery(route.route, query), false);
  }
  const api = createCoreUploadAPI({
    async get(_path, query) {
      if (!query) return { items: [published], next: cursor };
      assert.deepEqual(query, { before: cursor, limit: 50 });
      return { items: [], next: null };
    },
  });
  const page = await api.listReceipts({ limit: 50 });
  assert.equal(page.nextCursor, cursor);
  assert.equal((await api.listReceipts({ limit: 50, cursor: page.nextCursor! })).nextCursor, null);
});

test('the account name is scoped to /me and a negative logout receipt cannot claim success', async () => {
  const readName = createCoreAccountNameReader({
    async get(path) { assert.equal(path, '/core/v1/me'); return { name: 'Library User', level: 20 }; },
    async post() { throw Error('no mutation'); },
  });
  assert.equal(await readName(new AbortController().signal), 'Library User');
  const audience = { configured: true, available: true, scopes: ['core.library.read'] };
  const session = mapAuthSession({
    auth_configured: true, authenticated: true, security_state: 'ready', user: { sub: 'fixture' },
    audiences: { core: audience, backend: audience },
  });
  const auth = new AuthController({
    async readSession() { return session; },
    async refresh() { return session; },
    async logout() { return { loggedOut: false, endSessionUrl: null }; },
  }, true);
  try {
    await auth.check();
    await auth.logout();
    assert.equal(auth.getSnapshot().authenticated, true);
    assert.ok(auth.getSnapshot().error);
  } finally { auth.dispose(); }
});
