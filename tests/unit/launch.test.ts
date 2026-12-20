import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { loadLaunch, parseEnv, parseLaunchArgs, readLaunchConfig, readConfig, resolveLaunch } from '../../scripts/launch.ts';
test('shell overrides root env and defaults; no implicit fallback on empty value', () => { const v = resolveLaunch(parseEnv('BOOELUO_WEB_DEV_PORT=5300'), { BOOELUO_WEB_DEV_PORT: '5301' }); assert.equal(v.BOOELUO_WEB_DEV_PORT, '5301'); assert.throws(() => resolveLaunch({}, { BOOELUO_WEB_CONFIG_FILE: '' })); });
test('launch env accepts comments, CRLF, and literal values', () => { assert.equal(parseEnv('# comment\r\nBOOELUO_WEB_DEV_PORT=5200\r\n').BOOELUO_WEB_DEV_PORT, '5200'); });
for (const source of ['VITE_TOKEN=secret', 'BOOELUO_WEB_DEV_PORT=${PORT}', 'BOOELUO_WEB_DEV_PORT="5200"', 'export BOOELUO_WEB_DEV_PORT=5200', 'BOOELUO_WEB_DEV_PORT=5200\nBOOELUO_WEB_DEV_PORT=5300'])
  test(`invalid env subset: ${source.slice(0, 25)}`, () => assert.throws(() => parseEnv(source)));
test('configurable IPv4 binding requires exact browser host for wildcard', () => {
  assert.equal(resolveLaunch({}, {}).BOOELUO_WEB_PUBLIC_HOST, '127.0.0.1');
  assert.equal(resolveLaunch({}, { BOOELUO_WEB_BIND_HOST: '192.168.1.55' }).BOOELUO_WEB_PUBLIC_HOST, '192.168.1.55');
  assert.equal(resolveLaunch({}, { BOOELUO_WEB_BIND_HOST: '0.0.0.0', BOOELUO_WEB_PUBLIC_HOST: '192.168.1.55' }).BOOELUO_WEB_PUBLIC_HOST, '192.168.1.55');
  assert.equal(resolveLaunch({}, { BOOELUO_WEB_BIND_HOST: '0.0.0.0', BOOELUO_WEB_PUBLIC_HOST: 'booru.lan' }).BOOELUO_WEB_PUBLIC_HOST, 'booru.lan');
  assert.throws(() => resolveLaunch({}, { BOOELUO_WEB_BIND_HOST: '0.0.0.0' }), /BOOELUO_WEB_PUBLIC_HOST/);
  assert.throws(() => resolveLaunch({}, { COMPOSE_PROJECT_NAME: 'booeluo' }));
});
for (const bind of ['localhost', '::', '127.0.0.01', '192.168.1', '192.168.1.999', '255.255.255.255', '224.1.2.3', '0.1.2.3', '1.2.3.4:5', '1.2.3.4/24'])
  test('reject invalid or noncanonical IPv4 binding ' + bind, () => assert.throws(() => resolveLaunch({}, { BOOELUO_WEB_BIND_HOST: bind })));
for (const host of ['0.0.0.0', '999.1.2.3', '127.0.0.01', '192.168.1.2:3000', 'https://example.com', 'bad_host', '-broken.test', 'bad..host', 'foo.test/other'])
  test('reject invalid browser host ' + host, () => assert.throws(() => resolveLaunch({}, { BOOELUO_WEB_PUBLIC_HOST: host })));
for (const port of ['80', '0', '-1', '65536', '3e3', '3000; echo secret'])
  test(`invalid port ${port}`, () => assert.throws(() => resolveLaunch({}, { BOOELUO_WEB_HOST_PORT: port })));
test('ambient Compose settings cannot change the resolved launch file', () => { const v = resolveLaunch({}, { COMPOSE_FILE: '/tmp/backend.yaml', VITE_TOKEN: 'sentinel' }); assert.equal(v.BOOELUO_WEB_CONFIG_FILE, './conf/frontend.yaml'); assert.ok(!JSON.stringify(v).includes('sentinel')); });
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
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('launch mode is an explicit, strict command-line opt-in', () => {
  assert.equal(parseLaunchArgs([]), false);
  assert.equal(parseLaunchArgs(['--live']), true);
  for (const args of [['--live=false'], ['--live=true'], ['--live', '--live'], ['--host', '0.0.0.0'], ['live']])
    assert.throws(() => parseLaunchArgs(args));
});
test('legacy and current launch files cannot activate Live Mode on their own', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'booeluo-mode-'));
  try {
    const base = JSON.parse(readFileSync(new URL('../../conf/frontend.json', import.meta.url), 'utf8'));
    const settings = resolveLaunch({}, { BOOELUO_WEB_CONFIG_FILE: 'local.json' });
    const file = path.join(dir, 'local.json');
    for (const mode of ['offline', 'live']) {
      writeFileSync(file, JSON.stringify({ ...base, dataSource: { mode } }));
      assert.equal(readLaunchConfig(settings, dir, {}).config.dataSource.mode, 'offline');
      assert.equal(readLaunchConfig(settings, dir, {}, true).config.dataSource.mode, 'live');
    }
    delete base.dataSource;
    writeFileSync(file, JSON.stringify(base));
    assert.equal(readLaunchConfig(settings, dir, {}).config.dataSource.mode, 'offline');
    assert.equal(readLaunchConfig(settings, dir, {}, true).config.dataSource.mode, 'live');
    for (const dataSource of [null, { mode: 'invalid' }, { mode: 'live', extra: true }]) {
      writeFileSync(file, JSON.stringify({ ...base, dataSource }));
      assert.throws(() => readLaunchConfig(settings, dir, {}, true));
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('new YAML supports both launch modes without credentials in the public snapshot', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'booeluo-mode-yaml-'));
  try {
    const source = readFileSync(new URL('../../conf/frontend.yaml', import.meta.url), 'utf8');
    writeFileSync(path.join(dir, 'local.yaml'), source + '\nbackend:\n  url: http://127.0.0.1:46273\n  clientTokenFile: ../secrets/client\n  adminTokenFile: /private/admin\n');
    const settings = resolveLaunch({}, { BOOELUO_WEB_CONFIG_FILE: 'local.yaml' });
    for (const live of [false, true]) {
      const { config, gatewayEnv } = readLaunchConfig(settings, dir, { BOOELUO_API_CLIENT_TOKEN_FILE: '../override/client' }, live);
      assert.equal(config.dataSource.mode, live ? 'live' : 'offline');
      assert.equal(gatewayEnv.BOOELUO_API_CLIENT_TOKEN_FILE, '../override/client');
      assert.equal(gatewayEnv.BOOELUO_API_ADMIN_TOKEN_FILE, '/private/admin');
      assert.ok(!Object.hasOwn(config, 'backend'));
      assert.ok(!JSON.stringify(config).includes('/private/admin'));
      assert.ok(!JSON.stringify(config).includes('../override/client'));
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
