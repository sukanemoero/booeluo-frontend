import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const resultPath = path.join(root, '.artifacts/privacy-build.json');
mkdirSync(path.dirname(resultPath), { recursive: true });
writeFileSync(resultPath, JSON.stringify({ passed: false, reason: 'Not yet completed.' }) + '\n');
if (!existsSync(path.join(root, 'node_modules/vite/bin/vite.js'))) throw new Error('Install the pinned toolchain before running the privacy build test.');
const temp = mkdtempSync(path.join(os.tmpdir(), 'booeluo-build-privacy-'));
const sentinel = 'BOOELUO_SENTINEL_NOT_A_REAL_SECRET_71dd9a';
try {
  // Isolated build: do not overwrite a checkout .env or user overrides.
  for (const item of ['LICENSE', 'src', 'scripts', 'packages', 'public', 'conf/frontend.json', 'package.json', 'tsconfig.json', 'vite.config.ts', 'index.html']) {
    mkdirSync(path.dirname(path.join(temp, item)), { recursive: true });
    cpSync(path.join(root, item), path.join(temp, item), { recursive: true });
  }
  symlinkSync(path.join(root, 'node_modules'), path.join(temp, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  writeFileSync(path.join(temp, '.env'), `VITE_ADMIN_TOKEN=${sentinel}\nBACKEND_PASSWORD=${sentinel}\n`);
  writeFileSync(path.join(temp, '.env.production.local'), `VITE_TOKEN=${sentinel}\n`);
  mkdirSync(path.join(temp, '.vault'), { mode: 0o700 });
  writeFileSync(path.join(temp, '.vault/credentials.age'), sentinel, { mode: 0o600 });
  writeFileSync(path.join(temp, '.vault/frontend.sqlite3'), sentinel, { mode: 0o600 });
  writeFileSync(path.join(temp, '.vault/keyring.json'), sentinel, { mode: 0o600 });
  const result = spawnSync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build'], {
    cwd: temp, stdio: 'inherit', env: { ...process.env, BOOELUO_BUILD_COMMIT: sentinel, VITE_ADMIN_TOKEN: sentinel, BACKEND_PASSWORD: sentinel, BOOELUO_WEB_CONFIG_FILE: 'missing-on-purpose.json' },
  });
  if (result.status !== 0) throw new Error('Isolated Vite privacy build failed.');
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]);
  if (!readFileSync(path.join(temp, 'dist/LICENSE.txt')).equals(readFileSync(path.join(root, 'LICENSE')))) throw new Error('Project license mismatch.');
  const notices = readFileSync(path.join(temp, 'dist/THIRD_PARTY_LICENSES.txt'), 'utf8');
  if (!notices.includes('react-dom') || !notices.includes('Permission is hereby granted')) throw new Error('Missing React license notices.');
  const files = walk(path.join(temp, 'dist'));
  for (const file of files) if (readFileSync(file).includes(Buffer.from(sentinel))) throw new Error('A sentinel launch secret leaked into a browser artifact.');
  writeFileSync(resultPath, JSON.stringify({ passed: true, checkedFiles: files.length, test: 'isolated build; dotenv, shell and repository vault sentinel exclusion; build independent of selected runtime config' }, null, 2) + '\n');
  console.log(`Privacy build passed: ${files.length} browser artifacts checked.`);
} finally { rmSync(temp, { recursive: true, force: true }); }
