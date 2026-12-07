import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { loadLaunch, parseEnv, readConfig, resolveLaunch } from '../../scripts/launch.ts';
test('shell overrides root env and defaults; no implicit fallback on empty value', () => { const v = resolveLaunch(parseEnv('BOOELUO_WEB_DEV_PORT=5300'), { BOOELUO_WEB_DEV_PORT: '5301' }); assert.equal(v.BOOELUO_WEB_DEV_PORT, '5301'); assert.throws(() => resolveLaunch({}, { BOOELUO_WEB_CONFIG_FILE: '' })); });
test('launch env accepts comments, CRLF, and literal values', () => { assert.equal(parseEnv('# comment\r\nBOOELUO_WEB_DEV_PORT=5200\r\n').BOOELUO_WEB_DEV_PORT, '5200'); });
for (const source of ['VITE_TOKEN=secret', 'BOOELUO_WEB_DEV_PORT=${PORT}', 'BOOELUO_WEB_DEV_PORT="5200"', 'export BOOELUO_WEB_DEV_PORT=5200', 'BOOELUO_WEB_DEV_PORT=5200\nBOOELUO_WEB_DEV_PORT=5300'])
  test(`invalid env subset: ${source.slice(0, 25)}`, () => assert.throws(() => parseEnv(source)));
test('public bind and backend project namespace reject', () => { assert.throws(() => resolveLaunch({}, { BOOELUO_WEB_BIND_HOST: '0.0.0.0' })); assert.throws(() => resolveLaunch({}, { COMPOSE_PROJECT_NAME: 'booeluo' })); });
for (const port of ['80', '0', '-1', '65536', '3e3', '3000; echo secret'])
  test(`invalid port ${port}`, () => assert.throws(() => resolveLaunch({}, { BOOELUO_WEB_HOST_PORT: port })));
test('ambient Compose settings cannot change the resolved launch file', () => { const v = resolveLaunch({}, { COMPOSE_FILE: '/tmp/backend.yaml', VITE_TOKEN: 'sentinel' }); assert.equal(v.BOOELUO_WEB_CONFIG_FILE, './conf/frontend.json'); assert.ok(!JSON.stringify(v).includes('sentinel')); });
test('missing explicitly selected config fails', () => assert.throws(() => readConfig(resolveLaunch({}, { BOOELUO_WEB_CONFIG_FILE: '/not-present/config.json' }))));
test('absent .env is allowed; config directories, symlinks and oversize files reject', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'booeluo-test-'));
  try {
    assert.equal(loadLaunch(dir, {}).BOOELUO_WEB_DEV_PORT, '5173');
    mkdirSync(path.join(dir, 'directory.json'));
    assert.throws(() => readConfig(resolveLaunch({}, { BOOELUO_WEB_CONFIG_FILE: 'directory.json' }), dir));
    writeFileSync(path.join(dir, 'large.json'), 'x'.repeat(65537));
    assert.throws(() => readConfig(resolveLaunch({}, { BOOELUO_WEB_CONFIG_FILE: 'large.json' }), dir));
    symlinkSync(path.join(dir, 'large.json'), path.join(dir, 'link.json'));
    assert.throws(() => readConfig(resolveLaunch({}, { BOOELUO_WEB_CONFIG_FILE: 'link.json' }), dir));
  }
  finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
