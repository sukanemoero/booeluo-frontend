import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const origin = new URL(process.env.BOOELUO_E2E_BASE_URL ?? 'http://127.0.0.1:3000');
if (!['127.0.0.1', 'localhost'].includes(origin.hostname) || origin.protocol !== 'http:') throw new Error('E2E is restricted to an isolated local frontend.');
const output = path.resolve('.artifacts'); mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.BOOELUO_BROWSER_EXECUTABLE ? { executablePath: process.env.BOOELUO_BROWSER_EXECUTABLE } : {}) });
let passed = false;
const checks = [];
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const page = await context.newPage();
const errors = []; const external = []; const backend = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('request', (request) => { const url = new URL(request.url()); if (url.origin !== origin.origin) external.push(url.origin); if (/^\/(v1|api|media)(\/|$)/.test(url.pathname)) backend.push(url.pathname); });
await page.addInitScript(() => {
  window.__fileReads = 0;
  const original = URL.createObjectURL; URL.createObjectURL = function (...args) { window.__fileReads++; return original.apply(this, args); };
  const arrayBuffer = Blob.prototype.arrayBuffer; Blob.prototype.arrayBuffer = function (...args) { window.__fileReads++; return arrayBuffer.apply(this, args); };
  const read = FileReader.prototype.readAsDataURL; FileReader.prototype.readAsDataURL = function (...args) { window.__fileReads++; return read.apply(this, args); };
});
try {
  await page.goto(new URL('/posts', origin).href);
  await page.getByTestId('server-status').getByText('\u96e2\u7dda', { exact: true }).waitFor();
  await page.getByText('BACKEND_ADAPTER_NOT_INSTALLED', { exact: true }).waitFor();
  assert.ok(!(await page.locator('.section-meta').innerText()).includes('0 posts'));
  checks.push('offline shell and truthful unknown collection count');
  for (const route of ['/tags', '/pools', '/favorites', '/history', '/upload', '/search', '/jobs', '/system', '/settings', '/posts/demo/123', '/jobs/test']) {
    await page.goto(new URL(route, origin).href); await page.locator('h1').waitFor();
    assert.equal(await page.locator('.fatal').count(), 0);
  }
  checks.push('all feature routes and deep links render');
  await page.goto(new URL('/upload', origin).href);
  await page.locator('input[type=file]').setInputFiles(Array.from({ length: 100 }, (_, i) => ({ name: `synthetic-${i}.${i % 10 === 0 ? 'exe' : 'png'}`, mimeType: 'application/octet-stream', buffer: Buffer.from('safe synthetic bytes; never decode') })));
  assert.equal(await page.locator('.upload-item').count(), 100);
  await page.getByRole('button', { name: '\u5617\u8a66\u4e0a\u50b3', exact: true }).click();
  assert.equal(await page.locator('.upload-item .badge-offline').count(), 90);
  assert.equal(await page.evaluate(() => window.__fileReads), 0);
  assert.ok(!(await page.evaluate(() => JSON.stringify(localStorage))).includes('synthetic-'));
  await page.locator('.sidebar a[href="/system"]').click();
  await page.locator('.global-upload').click();
  assert.equal(await page.locator('.upload-item').count(), 100);
  await page.reload(); await page.locator('h1').waitFor();
  assert.equal(await page.locator('.upload-item').count(), 0);
  checks.push('100 mixed files; no previews, reads, storage, fake receipt, or lost cross-route queue');
  await page.goto(new URL('/system', origin).href);
  await page.getByRole('heading', { name: 'Ping Monitor' }).waitFor();
  assert.equal(await page.getByRole('button', { name: '立即檢查', exact: true }).isDisabled(), true);
  await page.getByRole('button', { name: 'Diagnostics', exact: true }).click();
  await page.getByRole('button', { name: '重新檢查', exact: true }).click();
  await page.getByRole('button', { name: 'Ping Monitor', exact: true }).click();
  await page.getByTestId('server-status').getByText('\u96e2\u7dda', { exact: true }).waitFor();
  await page.screenshot({ path: path.join(output, 'system-desktop.png'), fullPage: true });
  for (const target of ['/.env', '/conf/frontend.json', '/scripts/launch.ts', '/v1/jobs', '/media/missing', '/assets/missing.js']) {
    const response = await context.request.get(new URL(target, origin).href); assert.ok(response.status() >= 400, `${target} must not return SPA HTML`);
  }
  const configResponse = await context.request.get(new URL('/runtime-config.json', origin).href);
  assert.ok(configResponse.headers()['cache-control'].includes('no-store'));
  const config = await configResponse.json();
  const health = await (await context.request.get(new URL('/healthz', origin).href)).json(); assert.equal(health.scope, 'frontend-http-only');
  checks.push('private paths and unsupported backend routes fail; config is public/no-store; health is frontend-only');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(new URL('/posts', origin).href);
  await page.getByRole('button', { name: '\u958b\u555f\u5c0e\u89bd', exact: true }).click();
  await page.locator('dialog[open]').waitFor(); await page.keyboard.press('Escape');
  assert.equal(await page.locator('dialog[open]').count(), 0);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.screenshot({ path: path.join(output, 'posts-mobile.png'), fullPage: true });
  checks.push('mobile layout and native dialog keyboard dismissal');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(new URL('/settings', origin).href); await page.locator('input[value=dark]').check();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await page.reload(); await page.locator('h1').waitFor(); assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await page.goto(new URL('/posts', origin).href); await page.screenshot({ path: path.join(output, 'posts-dark.png'), fullPage: true });
  checks.push('versioned cosmetic preferences survive reload');
  await page.goto(new URL('/settings', origin).href);
  const density = page.locator('.information-density-setting select');
  await density.selectOption('compact');
  assert.equal(await page.locator('.app-shell').getAttribute('data-information-density'), 'compact');
  await page.locator('.sidebar a[href="/system"]').click();
  const diagnostics = page.getByRole('button', { name: 'Diagnostics', exact: true });
  await diagnostics.click();
  const group = page.locator('.information-group');
  await group.waitFor();
  assert.equal(await page.locator('.app-shell').getAttribute('data-information-density'), 'compact');
  await group.getByRole('button', { name: '全部展開', exact: true }).click();
  const disclosures = group.locator('.information-disclosure-button');
  assert.ok(await disclosures.count() > 0);
  assert.ok((await disclosures.evaluateAll(rows => rows.map(row => row.getAttribute('aria-expanded')))).every(v => v === 'true'));
  await group.getByRole('button', { name: '全部收合', exact: true }).click();
  assert.ok((await disclosures.evaluateAll(rows => rows.map(row => row.getAttribute('aria-expanded')))).every(v => v === 'false'));
  await disclosures.first().focus();
  await page.keyboard.press('Enter');
  assert.equal(await disclosures.first().getAttribute('aria-expanded'), 'true');
  await page.reload(); await diagnostics.click(); await group.waitFor();
  assert.equal(await page.locator('.app-shell').getAttribute('data-information-density'), 'comfortable');
  for (const width of [320, 390, 768, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of ['/system', '/search', '/settings']) {
      await page.goto(new URL(route, origin).href); await page.locator('h1').waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${route} overflow at ${width}px`);
    }
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  checks.push('in-memory density, group disclosure, keyboard interaction and narrow layout');
  const disabled = structuredClone(config); for (const name of ['upload', 'search', 'jobs', 'analysis']) disabled.modules[name].enabled = false;
  await page.route('**/runtime-config.json', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(disabled) }));
  await page.goto(new URL('/upload', origin).href); await page.getByText('\u6b64\u529f\u80fd\u5df2\u5728\u8a2d\u5b9a\u4e2d\u505c\u7528', { exact: true }).waitFor();
  assert.equal(await page.locator('.sidebar a[href="/upload"]').count(), 0);
  await page.unroute('**/runtime-config.json');
  await page.route('**/runtime-config.json', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...config, dataSource: { mode: 'http' } }) }));
  await page.goto(new URL('/posts', origin).href); await page.locator('.fatal').waitFor();
  assert.equal(await page.locator('.app-shell').count(), 0);
  checks.push('disabled routes cannot be reached; invalid live mode fails closed');
  assert.deepEqual(errors, []); assert.deepEqual(external, []); assert.deepEqual(backend, []);
  checks.push('no browser exceptions, external requests, backend requests, or private file transfer');
  passed = true;
  console.log(JSON.stringify({ passed, checks }, null, 2));
} finally {
  writeFileSync(path.join(output, 'browser-result.json'), JSON.stringify({ passed, checks, browserVersion: browser.version(), runtime: process.version, errors, external, backend }, null, 2) + '\n');
  await browser.close();
}
