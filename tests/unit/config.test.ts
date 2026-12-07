import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseConfig } from '../../src/app/config.ts';
const baseline = () => JSON.parse(readFileSync(new URL('../../conf/frontend.json', import.meta.url), 'utf8'));
test('baseline is offline, deeply frozen and independent of a backend', () => { const c = parseConfig(baseline()); assert.equal(c.dataSource.mode, 'offline'); assert.equal(c.app.locale, 'zh-TW'); assert.ok(Object.isFrozen(c.modules.upload.allowedExtensions)); });
for (const mode of ['real', 'api', 'mock', 'http', '', null])
  test(`unsupported data source rejects: ${String(mode)}`, () => { const c = baseline(); c.dataSource.mode = mode; assert.throws(() => parseConfig(c)); });
for (const path of ['root', 'app', 'dataSource', 'modules', 'upload'])
  test(`unknown key rejects in ${path}`, () => { const c = baseline(); const target = path === 'root' ? c : path === 'upload' ? c.modules.upload : c[path]; target.secret = 'sentinel'; assert.throws(() => parseConfig(c), (error: unknown) => error instanceof Error && !error.message.includes('sentinel')); });
test('schema version is exact', () => { const c = baseline(); c.schemaVersion = 2; assert.throws(() => parseConfig(c)); });
test('missing config field does not silently default', () => { const c = baseline(); delete c.app.theme; assert.throws(() => parseConfig(c)); });
test('out-of-range queue/concurrency is rejected', () => { const c = baseline(); c.modules.upload.maxConcurrent = 9; assert.throws(() => parseConfig(c)); c.modules.upload.maxConcurrent = 3; c.modules.upload.maxQueueItems = 1; assert.throws(() => parseConfig(c)); });
test('unsafe extension and duplicate allowlist values reject', () => { const c = baseline(); c.modules.upload.allowedExtensions = ['.svg']; assert.throws(() => parseConfig(c)); c.modules.upload.allowedExtensions = ['.png', '.png']; assert.throws(() => parseConfig(c)); });
test('disabled initial route rejects', () => { const c = baseline(); c.app.initialRoute = '/upload'; c.modules.upload.enabled = false; assert.throws(() => parseConfig(c)); });
test('all optional modules can be off; system and Library remain', () => {
  const c = baseline(); for (const name of ['upload', 'search', 'analysis', 'jobs'])
    c.modules[name].enabled = false; assert.equal(parseConfig(c).app.initialRoute, '/posts');
});
test('jobs navigation may be off while upload metadata queue is enabled', () => { const c = baseline(); c.modules.jobs.enabled = false; assert.equal(parseConfig(c).modules.upload.enabled, true); });
test('system status cannot be disabled', () => { const c = baseline(); c.modules.system.enabled = false; assert.throws(() => parseConfig(c)); });
