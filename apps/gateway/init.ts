import { readdirSync, readFileSync } from 'node:fs';
import { age, verifyTools } from '../../packages/crypto/age.ts';
import { nativeIdentity } from '../../scripts/connection/age-vault.ts';
import { privateDir, privateFile, createIdentity, dataDir, keyDir, identityFile } from './identity-file.ts';
process.umask(0o077);
privateDir(dataDir);
privateDir(keyDir);
verifyTools();
const entries = readdirSync(keyDir).filter(n => n !== '.volume');
if (entries.includes('identity')) {
  privateFile(identityFile, 65536);
  const raw = readFileSync(identityFile);
  try { const key = nativeIdentity(raw); key.identity.fill(0); } finally { raw.fill(0); }
  console.log('Existing identity retained. No key was replaced.');
} else {
  if (entries.length || readdirSync(dataDir).some(n => n !== '.volume')) throw new Error('Refusing to generate a replacement key for nonempty storage.');
  const raw = age('age-keygen', ['-pq']);
  try {
    const key = nativeIdentity(raw);
    try { createIdentity(key.identity); } finally { key.identity.fill(0); }
    console.log('Created separate native PQ identity. Back it up independently before relying on the vault.');
  } finally { raw.fill(0); }
}
