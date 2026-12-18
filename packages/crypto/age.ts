import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import type { Cipher } from './contract.ts';
const supportedAge = new Set(['1.3.2', '1.4.0']);
export function age(tool: 'age' | 'age-keygen', args: string[], input?: Buffer, interactive = false, pq = false): Buffer {
  const env: NodeJS.ProcessEnv = {};
  for (const key of ['PATH', 'HOME', 'TERM', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TMPDIR']) if (process.env[key] !== undefined) env[key] = process.env[key];
  // age 1.4 also enforces PQ-only mode via this flag. In 1.3.2 the
  // explicit native PQ identity and single native PQ recipient below are
  // required; no legacy recipient or classic-key fallback is permitted.
  if (pq) env.AGE_PQC_REQUIRED = 'YES';
  const result = spawnSync(tool, args, {
    ...(input === undefined ? {} : { input }),
    stdio: [input !== undefined ? 'pipe' : interactive ? 'inherit' : 'ignore', 'pipe', interactive ? 'inherit' : 'pipe'],
    env, timeout: interactive ? 120000 : 15000, maxBuffer: 262144, windowsHide: true,
  });
  if (result.status !== 0 || !Buffer.isBuffer(result.stdout)) throw new Error('age operation failed; check the pinned tools, identity and passphrase.');
  return result.stdout;
}
export function verifyTools(): void {
  const versions = (['age', 'age-keygen'] as const).map(tool => age(tool, ['--version']).toString('utf8').trim().replace(/^v/, ''));
  if (!versions[0] || !supportedAge.has(versions[0]) || versions[0] !== versions[1]) {
    throw new Error('Managed vault requires matching age and age-keygen versions 1.3.2 or 1.4.0 from a trusted installation.');
  }
}

export function ageCipher(dir: string): Cipher {
  return {
    seal: (plaintext, recipient) => age('age', ['-r', recipient], plaintext, false, true),
    open(ciphertext, identity) {
      // age receives its private key through stdin. Only encrypted bytes
      // are written to a transient owner-private file.
      const temp = mkdtempSync(path.join(dir, '.cipher-'));
      const file = path.join(temp, 'input.age');
      try {
        writeFileSync(file, ciphertext, { mode: 0o600, flag: 'wx' });
        return age('age', ['-d', '-i', '-', file], identity, false, true);
      } finally { rmSync(temp, { recursive: true, force: true }); }
    },
  };
}
