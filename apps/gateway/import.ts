import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { age, ageCipher, verifyTools } from '../../packages/crypto/age.ts';
import { openSqliteStore } from '../../packages/storage/sqlite.ts';
import { nativeIdentity } from '../../scripts/connection/age-vault.ts';
import { decodeVault } from '../../scripts/connection/model.ts';
import { privateDir, privateFile, createIdentity, dataDir, keyDir, identityFile } from './identity-file.ts';
process.umask(0o077);
if (!process.stdin.isTTY) throw new Error('Import requires an interactive terminal.');
privateDir(dataDir);
privateDir(keyDir);
privateDir('/recovery');
privateFile('/recovery/identity.age', 65536);
privateFile('/recovery/credentials.age', 131072);
verifyTools();
const raw = age('age', ['-d', '/recovery/identity.age'], undefined, true);
try {
  const key = nativeIdentity(raw);
  try {
    const bytes = readFileSync('/recovery/credentials.age');
    const plaintext = ageCipher(dataDir).open(bytes, key.identity);
    let revision: number;
    try { revision = decodeVault(plaintext).revision; } finally { plaintext.fill(0); }
    const store = openSqliteStore(dataDir);
    try {
      if (store.read() || existsSync(dataDir + '/credentials.age')) throw new Error('Import requires an empty destination; no data is overwritten.');
      const entries = readdirSync(keyDir).filter(n => n !== '.volume');
      if (entries.length) {
        // A retry is permitted only with the exact same imported identity.
        if (entries.length !== 1 || entries[0] !== 'identity') throw new Error('Inspect the existing key directory.');
        privateFile(identityFile, 65536);
        const existing = readFileSync(identityFile);
        try { if (!existing.equals(key.identity)) throw new Error('Destination has a different identity. Use a fresh deployment.'); } finally { existing.fill(0); }
      } else createIdentity(key.identity);
      store.compareAndSwap(null, { revision, ciphertext: bytes });
      console.log('Imported verified encrypted registry and original identity. Original recovery files retained.');
    } finally { store.close(); }
  } finally { key.identity.fill(0); }
} finally { raw.fill(0); }
