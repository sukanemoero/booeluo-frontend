import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadRuntimeConfig } from '../../src/infrastructure/config/load.ts';
import { parseConfig } from '../../src/app/config.ts';
const json = readFileSync(new URL('../../conf/frontend.json', import.meta.url), 'utf8');
test('runtime config fetch is fixed, same-origin, credentialless and noncached', async () => { const stub: typeof fetch = async (url, options) => { assert.equal(url, '/runtime-config.json'); assert.equal(options?.credentials, 'omit'); assert.equal(options?.cache, 'no-store'); assert.equal(options?.redirect, 'error'); return new Response(json, { headers: { 'Content-Type': 'application/json' } }); }; const c = await loadRuntimeConfig(parseConfig, stub); assert.equal(c.dataSource.mode, 'offline'); });
for (const [status, contentType, body] of [[404, 'application/json', '{}'], [200, 'text/html', '<html>fallback</html>'], [200, 'application/json', '{}'], [200, 'application/json', 'not json']] as const)
  test(`configuration fail-closed: ${status} ${contentType} ${body.slice(0, 10)}`, async () => { await assert.rejects(loadRuntimeConfig(parseConfig, async () => new Response(body, { status, headers: { 'Content-Type': contentType } }))); });
test('config reader bounds actual streaming bytes', async () => { await assert.rejects(loadRuntimeConfig(parseConfig, async () => new Response(' '.repeat(65537), { headers: { 'Content-Type': 'application/json' } }))); });
