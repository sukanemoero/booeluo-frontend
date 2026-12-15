import { lstatSync, realpathSync, readdirSync, linkSync, unlinkSync, openSync, closeSync, fsyncSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { age, verifyTools } from '../../packages/crypto/age.ts';

function privateDir(dir: string): void {
  const st = lstatSync(dir);
  if (!st.isDirectory() || st.uid !== process.getuid?.() || (st.mode & 0o077) !== 0 || realpathSync(dir) !== dir) throw new Error('Initialize owner-private volume directories first; do not relax permissions.');
}
const vault = '/var/lib/booeluo';
const keys = '/run/booeluo-keys';
const target = path.join(keys, 'identity');
privateDir(vault);
privateDir(keys);
verifyTools();
const entries = readdirSync(keys).filter(n => n !== '.volume');
if (entries.includes('identity')) {
  const st = lstatSync(target);
  if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1 || st.uid !== process.getuid?.() || (st.mode & 0o077) !== 0) throw new Error('Existing identity is unsafe.');
  console.log('Existing identity retained. No key was replaced.');
} else {
  if (entries.length || readdirSync(vault).some(n => n !== '.volume')) throw new Error('Refusing to generate a replacement key for nonempty storage.');
  const raw = age('age-keygen', ['-pq']);
  const temp = path.join(keys, '.init-' + randomUUID());
  try {
    const fd = openSync(temp, 'wx', 0o600);
    try { writeFileSync(fd, raw); fsyncSync(fd); } finally { closeSync(fd); }
    linkSync(temp, target);
    unlinkSync(temp);
    const dir = openSync(keys, 'r'); try { fsyncSync(dir); } finally { closeSync(dir); }
    console.log('Created separate native PQ identity. Back it up independently before relying on the vault.');
  } finally { raw.fill(0); }
}
