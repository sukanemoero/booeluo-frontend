// Synthetic fixtures against a built Offline Mode preview.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const origin = new URL(process.env.BOOELUO_E2E_BASE_URL ?? 'http://127.0.0.1:3000');
assert.ok(origin.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(origin.hostname));
const browser = await chromium.launch({
  headless: true,
  ...(process.env.BOOELUO_BROWSER_EXECUTABLE ? { executablePath: process.env.BOOELUO_BROWSER_EXECUTABLE } : {}),
});
const output = '.artifacts/frontend-ux';
await mkdir(output, { recursive: true });
const widths = [320, 390, 768, 1440];
const id = '00000000-0000-4000-8000-000000000001';
const longId = 'fixture-' + 'long-identifier-'.repeat(3);
const exact = '0.000000123456789012345678';
const configuration = revision => ({ revision, profiles: [{ profile: { id: longId, revision: 3 }, priority: 1 }], strategies: [], bindings: [] });
const review = { id, kind: 'entity_link', state: 'open', created_at: '2026-12-08T01:00:00Z', payload: {} };

async function assertLayout(page, scope, width, verifyFields = false) {
  await page.setViewportSize({ width, height: 900 });
  const result = await scope.evaluate((el, verifyFields) => {
    const fields = [...el.querySelectorAll('dl.managed-ai-fields > div')].filter(row => row.getClientRects().length);
    return {
      pageFits: document.documentElement.scrollWidth <= innerWidth,
      fields: fields.length,
      invalid: verifyFields ? fields.some(row => {
        const [term, value] = [...row.children].map(cell => cell.getBoundingClientRect());
        const horizontal = term.left < value.right && value.left < term.right;
        const vertical = term.top < value.bottom && value.top < term.bottom;
        return value.width < 60 || (horizontal && vertical) || value.right > innerWidth + 1;
      }) : false,
    };
  }, verifyFields);
  assert.equal(result.pageFits, true, 'page overflow at ' + width);
  if (verifyFields) assert.ok(result.fields > 0 && !result.invalid, 'unusable or overlapping fields at ' + width);
}

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const config = await (await context.request.get(new URL('/runtime-config.json', origin).href)).json();
  assert.equal(config.dataSource.mode, 'offline');
  const page = await context.newPage();
  const button = name => page.getByRole('button', { name, exact: true });
  const writes = [], outbound = [], errors = [], reads = [];
  page.on('pageerror', error => errors.push(error.message));
  let writable = false, decisionSent = false, reviewForbidden = false;

  await page.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (url.origin !== origin.origin) { outbound.push(url.origin); return route.abort(); }
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/runtime-config.json') return json({ ...config, dataSource: { mode: 'live' } });
    if (!path.startsWith('/v1/') && !path.startsWith('/health/')) return route.continue();
    if (request.method() !== 'GET') {
      writes.push({ path, method: request.method() });
      if (path === '/v1/review/items/' + id + '/approve') {
        decisionSent = true;
        return json({ error: { code: 'unavailable' } }, 503);
      }
      return json({ error: { code: 'forbidden' } }, 403);
    }
    reads.push(path);
    if (path === '/v1/frontend/diagnostics') return json({ admin_writes_enabled: writable });
    if (path === '/v1/review/items') {
      if (reviewForbidden) return json({ error: { code: 'forbidden' } }, 403);
      const state = url.searchParams.get('state');
      const item = decisionSent && state === 'approved' ? { ...review, state } : !decisionSent && state === 'open' ? review : null;
      return json({ items: item ? [item] : [] });
    }
    if (path === '/v1/ai/configurations/active') return json({ configuration: configuration(7), draft_revision: 8, observations: [], runtime_verified: false });
    if (path === '/v1/ai/bindings') return json(configuration(8));
    if (path === '/v1/ai/configurations/history' || path === '/v1/ai/tests') return json({ items: [] });
    if (path === '/v1/ai/readiness') return json({ enabled: true, capabilities: [] });
    if (path === '/v1/ai/usage') return json({ items: [{ account: longId, available: true, cap_usd: '100.00', settled_usd: exact, unresolved_usd: exact }] });
    return json({ error: { code: 'unavailable' } }, 503);
  });

  await page.goto(new URL('/review', origin).href);
  await page.getByRole('heading', { name: 'Review Center' }).waitFor();
  assert.equal(reads.includes('/v1/review/items'), false);
  reviewForbidden = true;
  await button('讀取審核').click();
  await page.locator('.review-workspace [role="alert"]').waitFor();
  reviewForbidden = false;
  await button('讀取審核').click();
  await page.getByRole('heading', { name: '候選 A' }).waitFor();
  assert.equal(await button('接受').isDisabled(), true);
  await button('讀取比較證據').click();
  await page.getByRole('heading', { name: '候選 B' }).waitFor();
  assert.equal(await page.locator('.review-workspace img').count(), 0);
  await button('實體管理').click();
  await page.getByRole('heading', { name: '實體管理' }).waitFor();
  await button('候選審核').click();
  writable = true;
  await button('讀取審核').click();
  await button('接受').click();
  await page.getByRole('heading', { name: '確認接受候選' }).waitFor();
  assert.deepEqual(writes, []);
  for (const width of widths) await assertLayout(page, page.locator('.review-workspace'), width);
  await page.screenshot({ path: output + '/review-confirmation.png', fullPage: true });
  await button('確認一次').click();
  await page.getByText('待查證項目：', { exact: false }).waitFor();
  await page.getByRole('heading', { name: '本頁沒有候選' }).waitFor();
  await button('已接受').click();
  await button('讀取審核').click();
  await page.getByRole('heading', { name: '候選 A' }).waitFor();
  assert.equal(await page.getByText('待查證項目：', { exact: false }).count(), 0);
  assert.equal(await button('接受').isDisabled(), true);
  assert.deepEqual(writes, [{ path: '/v1/review/items/' + id + '/approve', method: 'POST' }]);

  writable = false;
  await page.goto(new URL('/system', origin).href);
  await button('系統管理').click();
  await page.getByRole('heading', { name: '配置概況' }).waitFor();
  await page.getByText('r7', { exact: true }).waitFor();
  assert.equal(reads.includes('/v1/ai/usage'), false);
  assert.equal(reads.includes('/v1/ai/tests'), false);
  await button('配置與發布').click();
  const active = page.locator('.managed-ai-section').filter({ has: page.getByRole('heading', { name: 'Active Release', exact: true }) });
  await active.getByText('技術診斷（已授權欄位）').click();
  for (const width of widths) await assertLayout(page, active, width, true);
  assert.equal(await button('發布 Active Release').isDisabled(), true);
  await page.screenshot({ path: output + '/managed-ai-active-release.png', fullPage: true });

  await button('使用量與預算').click();
  const budget = page.locator('.managed-ai-budget');
  await budget.waitFor();
  assert.equal(await budget.getByText(exact + ' USD', { exact: true }).count(), 2);
  assert.equal(await budget.getByText('未確認', { exact: true }).count() > 0, true);
  await budget.getByText('技術診斷（已授權欄位）').click();
  for (const width of widths) await assertLayout(page, budget, width, true);
  await page.screenshot({ path: output + '/managed-ai-budget.png', fullPage: true });
  await button('測試中心').click();
  await page.getByRole('heading', { name: '測試歷史', exact: true }).waitFor();
  await page.locator('.sidebar a[href="/settings"]').click();
  await page.locator('input[value=dark]').check();
  await page.locator('.information-density-setting select').selectOption('compact');
  await page.locator('.sidebar a[href="/system"]').click();
  await button('系統管理').click();
  await button('使用量與預算').click();
  await budget.getByText('技術診斷（已授權欄位）').click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  assert.equal(await page.locator('.app-shell').getAttribute('data-information-density'), 'compact');
  for (const width of widths) await assertLayout(page, budget, width, true);
  await assertLayout(page, budget, 320, true);
  await page.screenshot({ path: output + '/managed-ai-budget-mobile-dark.png', fullPage: true });
  assert.deepEqual(writes, [{ path: '/v1/review/items/' + id + '/approve', method: 'POST' }]);
  assert.deepEqual(outbound, []);
  assert.deepEqual(errors, []);
  console.log('Frontend UX fixture passed: review reconciliation, tab-scoped AI reads, exact budgets and nested field geometry.');
} finally {
  await browser.close();
}
