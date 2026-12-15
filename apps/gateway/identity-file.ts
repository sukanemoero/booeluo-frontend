import { lstatSync, realpathSync, linkSync, unlinkSync, openSync, closeSync, fsyncSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
export const dataDir = '/var/lib/booeluo';
export const keyDir = '/run/booeluo-keys';
export const identityFile = path.join(keyDir, 'identity');
export function privateDir(dir: string): void {
  const st = lstatSync(dir);
  if (!st.isDirectory() || st.uid !== process.getuid?.() || (st.mode & 0o077) !== 0 || realpathSync(dir) !== dir) throw new Error('Use canonical owner-private volume directories (0700).');
}
export function createIdentity(identity: Buffer): void {
  privateDir(keyDir);
  const temp = path.join(keyDir, '.init-' + randomUUID());
  const fd = openSync(temp, 'wx', 0o600);
  try {
    try { writeFileSync(fd, identity); fsyncSync(fd); } finally { closeSync(fd); }
    linkSync(temp, identityFile);
    const dir = openSync(keyDir, 'r'); try { fsyncSync(dir); } finally { closeSync(dir); }
  } finally { unlinkSync(temp); }
}
export function privateFile(file: string, max: number): void {
  const st = lstatSync(file);
  if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1 || st.uid !== process.getuid?.() || (st.mode & 0o077) !== 0 || st.size <= 0 || st.size > max || realpathSync(file) !== file) throw new Error('Use an owner-private regular file.');
}
