import { copyFileSync, constants } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
try { copyFileSync(path.join(root, '.env.example'), path.join(root, '.env'), constants.COPYFILE_EXCL); console.log('Created .env from .env.example. No secrets generated.'); }
catch (error) { if (error.code === 'EEXIST') console.log('Existing .env left unchanged.'); else { console.error('Could not initialize .env.'); process.exitCode = 1; } }
