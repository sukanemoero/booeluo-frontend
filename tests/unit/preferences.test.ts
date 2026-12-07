import test from 'node:test';
import assert from 'node:assert/strict';
import { readTheme, resetTheme, writeTheme } from '../../src/infrastructure/preferences/theme.ts';
test('missing/blocked/invalid storage cannot prevent startup', () => {
  assert.equal(readTheme('dark', null), 'dark'); assert.equal(readTheme('system', { getItem: () => { throw new Error('denied'); } }), 'system'); for (const raw of ['bad json', '{"version":2,"theme":"dark"}', '{"version":1,"theme":"remote"}'])
    assert.equal(readTheme('light', { getItem: () => raw }), 'light');
});
test('cosmetic persistence uses a versioned namespace and stores only theme', () => { let recorded = ''; writeTheme('dark', { setItem: (key, value) => { assert.equal(key, 'booeluo.frontend.preferences.v1'); recorded = value; } }); assert.deepEqual(JSON.parse(recorded), { version: 1, theme: 'dark' }); assert.equal(readTheme('light', { getItem: () => recorded }), 'dark'); });
test('write/reset failure is nonfatal', () => { assert.doesNotThrow(() => writeTheme('dark', { setItem: () => { throw new Error('blocked'); } })); assert.doesNotThrow(() => resetTheme({ removeItem: () => { throw new Error('blocked'); } })); });
