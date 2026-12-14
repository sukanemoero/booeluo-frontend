// Isolated browser regression: intercepted API fixtures, never a real model call.
// Run against a built OFFLINE preview: corepack yarn node tests/e2e/search.mjs
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const origin = new URL(process.env.BOOELUO_E2E_BASE_URL ?? 'http://127.0.0.1:3000');
if (!['127.0.0.1', 'localhost'].includes(origin.hostname) || origin.protocol !== 'http:') throw new Error('Isolated local preview required.');
const browser = await chromium.launch({ headless: true, ...(process.env.BOOELUO_BROWSER_EXECUTABLE ? { executablePath: process.env.BOOELUO_BROWSER_EXECUTABLE } : {}) });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const config = await (await context.request.get(new URL('/runtime-config.json', origin).href)).json();
  assert.equal(config.dataSource.mode, 'offline', 'Do not run this fixture against a live configuration.');
  assert.equal(config.modules.search.enabled, true);
  const page = await context.newPage();
  const errors = [], requests = [], external = [];
  page.on('pageerror', e => errors.push(e.message));
  const id = '00000000-0000-4000-8000-000000000001', asset = '00000000-0000-4000-8000-000000000002';
  const first = '00000000-0000-4000-8000-000000000003', second = '00000000-0000-4000-8000-000000000004';
  const runId = '00000000-0000-4000-8000-000000000005';
  const space = 'visual-' + 'long-profile-'.repeat(7);
  const profile = 'query-' + 'long-profile-'.repeat(7);
  const catalog = { spaces: [{ id: space, metric: 'cosine', dimension: 1536, members: [{ profile_id: profile, role: 'both', input_scopes: ['full','text'] }] }], rerank_profiles: [{ id: 'ranker', capability: 'rerank' }] };
  const plan = { intent: 'mood', strategy: 'weighted_rrf', version: 'adaptive-retrieval.v1', candidate_window: 128, channels: [{ role: 'visual', space_id: space, weight: 1 }], unavailable_roles: ['affective'], union_count: 60, eligible_count: 40 };
  const candidate = (candidate_id, ordinal, ranking_score, coverage) => ({ candidate_id, ordinal, asset_id: asset, revision: 1, components: [{ origin: 'text', space_id: space, metric: 'cosine', distance: .182412345, rank: ordinal }], assessment: { ranking_score, coverage, upper_bound: 1, signals: [] } });
  const set = { id, ranking_source: 'retrieval', fusion: 'adaptive_weighted_rrf', adaptive: plan, candidates: [candidate(first, 0, .8342, 1), candidate(second, 1, .6123, .8)], ranking: [first, second], hidden_candidates: 1 };
  let rejectNext = false;
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== origin.origin) { external.push(url.origin); return route.abort(); }
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/runtime-config.json') return json({ ...config, dataSource: { mode: 'live' } });
    if (url.pathname === '/v1/search/spaces') return json(catalog);
    if (url.pathname === '/v1/system/ai') return json({ enabled: true, search: { text_query: true, space_id: space, query_profile_id: profile, rerank_profile_id: 'ranker' } });
    if (url.pathname === `/v1/search/sets/${id}` && req.method() === 'GET') return json(set);
    if (req.method() === 'POST' && url.pathname.startsWith('/v1/search/')) {
      requests.push({ path: url.pathname, body: req.postDataJSON() });
      if (rejectNext) { rejectNext = false; return json({ error: { code: 'budget_exhausted' } }, 429); }
      if (url.pathname.endsWith('/rerank')) return json({ candidate_set: { ...set, ranking_source: `rerank:${runId}`, ranking: [second, first], reranks: [{ id: runId, status: 'succeeded', profile_id: 'ranker', scores: [{ candidate_id: second, rank: 0, score: 7.42 }] }] } });
      return json({ candidate_set: set });
    }
    if (url.pathname === '/v1/booru/posts') return json({ instance_id: 'demo', page: Number(url.searchParams.get('page') ?? 1), has_more: false, posts: [{ id: 1, instance_id: 'demo', tags: ['night'], width: 512, height: 512, rating: 's', processing: { asset_id: asset, revision: 1 }, media: {} }] });
    if (url.pathname.startsWith('/v1/') || url.pathname.startsWith('/health/')) return json({ error: { code: 'unavailable' } }, 503);
    return route.continue();
  });
  await page.goto(new URL('/search', origin).href);
  await page.locator('.search-refined').waitFor();
  await page.getByLabel('搜尋深度').selectOption('deep');
  await page.getByLabel('想找什麼圖片？').fill('cold night');
  const submit = page.getByRole('button', { name: '執行搜尋', exact: true });
  assert.equal(await submit.isEnabled(), false);
  await page.getByLabel('我確認本次查詢與條件可送往已核准的 AI 上游。').check();
  await submit.click();
  await page.locator('.search-index').first().waitFor();
  assert.equal(requests[0].body.adaptive.candidate_window, 128);
  assert.equal(requests[0].body.top_k, config.modules.search.pageSize);
  assert.deepEqual(await page.locator('.search-index strong').allInnerTexts(), ['83', '61']);
  assert.ok(!(await page.locator('.search-result-grid').innerText()).includes('0.182412345'));
  const resultLinks=page.locator('.search-result-grid [data-thumbnail-target]');
  await resultLinks.first().focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await resultLinks.nth(1).evaluate(el=>document.activeElement===el),true);
  await page.keyboard.press('ArrowLeft');
  assert.equal(await resultLinks.first().evaluate(el=>document.activeElement===el),true);
  const evidenceButton=page.getByRole('button', { name: '查看搜尋結果 1 的排序證據' });
  await evidenceButton.focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await evidenceButton.evaluate(el=>document.activeElement===el),true,'evidence button owns its focus');
  await page.keyboard.press('Enter');
  await page.locator('dialog.search-evidence-dialog[open]').waitFor();
  await page.locator('dialog.search-evidence-dialog').getByText('0.8342', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('dialog.search-evidence-dialog[open]').waitFor({ state: 'detached' });
  // The actual live form (including long catalog identifiers), not the offline placeholder.
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.getByRole('button', { name: '單空間', exact: true }).click();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `overflow: ${width}px`);
    await page.getByRole('button', { name: '文字／條件搜尋', exact: true }).click();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `overflow: ${width}px`);
  }
  // Local constraints may retain UI text in memory, but it must not reach the wire.
  await page.getByLabel('搜尋方向').selectOption('tags');
  await page.getByLabel('必要標籤（空白分隔）').fill('night');
  await submit.click();
  await page.waitForFunction(() => !document.querySelector('.search-refined button[type="submit"]')?.disabled);
  assert.equal(requests.at(-1).body.text, undefined);
  assert.equal(requests.at(-1).body.adaptive.intent, 'tags');
  // Selecting a native post does not execute a search or send any image bytes.
  const before = requests.length;
  await page.getByRole('button', { name: '以圖搜圖', exact: true }).click();
  await page.getByRole('button', { name: '從圖庫選擇', exact: true }).click();
  await page.getByRole('button', { name: '使用 Post #1 作為搜尋來源' }).focus();
  await page.keyboard.press('Enter');
  assert.equal(requests.length, before);
  await submit.click();
  await page.waitForFunction(() => !document.querySelector('.search-refined button[type="submit"]')?.disabled);
  assert.equal(requests.at(-1).path, '/v1/search/image');
  assert.equal(requests.at(-1).body.asset_id, asset);
  // Explicit rerank has a second consent and does not masquerade as adaptive score.
  await page.getByRole('button', { name: /重新排序（選用）/ }).click();
  await page.getByLabel('再次提供查詢文字').fill('night');
  const rerank = page.getByRole('button', { name: '執行重新排序', exact: true });
  assert.equal(await rerank.isEnabled(), false);
  await page.getByLabel('我另外核准查詢與候選文字證據外傳（不送圖片 bytes）。').check();
  await rerank.click();
  await page.locator('.search-index').first().waitFor({ state: 'detached' });
  assert.equal(requests.at(-1).body.with_images, false);
  // A refused new request does not clear the last authorized successful set.
  rejectNext = true;
  await submit.click();
  await page.getByRole('alert').filter({ hasText: '上次成功取得的結果' }).waitFor();
  assert.equal(await page.locator('.search-result-card').count(), 2);
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log('Search fixture regression passed. No real backend/provider request was forwarded.');
} finally { await browser.close(); }
