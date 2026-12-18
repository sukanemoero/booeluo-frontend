import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openSqliteStore } from '../../packages/storage/sqlite.ts';

test('encrypted storage is transactional and session exclusive', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'booeluo-sqlite-'));
  try {
    const a = openSqliteStore(dir);
    try {
      assert.equal(a.read(), null);
      const first = { revision: 7, ciphertext: Buffer.from('synthetic ciphertext') };
      a.compareAndSwap(null, first);
      assert.throws(() => a.compareAndSwap(null, first));
      assert.throws(() => a.compareAndSwap(first, { revision: 9, ciphertext: Buffer.from('invalid') }));
      const second = { revision: 8, ciphertext: Buffer.from('synthetic next ciphertext') };
      a.compareAndSwap(first, second);
      assert.deepEqual(a.read(), second);
      assert.throws(() => openSqliteStore(dir));
    } finally { a.close(); }
    const b = openSqliteStore(dir);
    try { assert.equal(b.read()?.revision, 8); } finally { b.close(); }
    assert.ok(readFileSync(path.join(dir, 'frontend.sqlite3')).includes(Buffer.from('SQLite format 3')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
