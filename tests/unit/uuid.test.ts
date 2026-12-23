import test from 'node:test';
import assert from 'node:assert/strict';
import { createUuidV4 } from '../../src/core/uuid.ts';

const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test('UUID v4 stays available without secure-context-only crypto.randomUUID', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis.crypto, 'randomUUID');
  Object.defineProperty(globalThis.crypto, 'randomUUID', { value: undefined, configurable: true });
  try {
    const ids = Array.from({ length: 256 }, () => createUuidV4());
    assert.equal(new Set(ids).size, ids.length);
    for (const id of ids) assert.match(id, uuidV4);
  } finally {
    if (descriptor) Object.defineProperty(globalThis.crypto, 'randomUUID', descriptor);
    else Reflect.deleteProperty(globalThis.crypto, 'randomUUID');
  }
});
