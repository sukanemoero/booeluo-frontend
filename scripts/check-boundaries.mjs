import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'src');
const files = [];
function walk(dir) { for (const entry of readdirSync(dir, { withFileTypes: true })) { const file = path.join(dir, entry.name); if (entry.isDirectory()) walk(file); else if (/\.tsx?$/.test(file)) files.push(file); } }
walk(src);
const graph = new Map();
const failures = [];
const feature = (file) => path.relative(src, file).split(path.sep)[0] === 'features' ? path.relative(src, file).split(path.sep)[1] : null;
for (const file of files) {
  const code = readFileSync(file, 'utf8');
  const rel = path.relative(src, file).replaceAll(path.sep, '/');
  const imports = [...code.matchAll(/(?:from\s+|import\s*\(\s*|import\s*)['"]([^'"]+)['"]/g)].map((m) => m[1]);
  const edges = [];
  for (const specifier of imports) {
    if (!specifier.startsWith('.')) continue;
    const target = path.resolve(path.dirname(file), specifier);
    if (!existsSync(target)) failures.push(`${rel}: missing import ${specifier}`);
    if (/\.tsx?$/.test(target)) edges.push(target);
    const destination = path.relative(src, target).replaceAll(path.sep, '/');
    const fromFeature = feature(file); const toFeature = feature(target);
    if (fromFeature && destination.startsWith('app/')) failures.push(`${rel}: feature imports app internals`);
    if ((rel.startsWith('core/') || rel.startsWith('shared/') || rel.startsWith('infrastructure/')) && (toFeature || destination.startsWith('app/'))) failures.push(`${rel}: lower layer imports application/feature`);
    if (toFeature && fromFeature !== toFeature && !/\/(?:index|ui)\.ts$/.test(target)) failures.push(`${rel}: private feature import ${specifier}`);
  }
  if (/\bfetch\s*\(/.test(code) && !['infrastructure/config/load.ts', 'infrastructure/http/client.ts', 'infrastructure/http/events.ts', 'infrastructure/http/core-upload.ts', 'infrastructure/http/credentials.ts'].includes(rel)) failures.push(`${rel}: browser fetch outside approved infrastructure`);
  if ((/new\s+XMLHttpRequest/.test(code) && rel !== 'infrastructure/http/upload.ts') || /new\s+(?:EventSource|WebSocket)|dangerouslySetInnerHTML|createObjectURL|new\s+FileReader|createImageBitmap|\.arrayBuffer\s*\(/.test(code)) failures.push(`${rel}: forbidden transport, unsafe preview, or HTML injection`);
  if (/localStorage|sessionStorage|indexedDB/.test(code) && rel !== 'infrastructure/preferences/theme.ts') failures.push(`${rel}: unauthorized browser persistence`);
  graph.set(file, edges);
}
const visiting = new Set(); const done = new Set();
function visit(file, trail) { if (visiting.has(file)) { failures.push(`Import cycle: ${[...trail, file].map((f) => path.relative(src, f)).join(' -> ')}`); return; } if (done.has(file)) return; visiting.add(file); for (const next of graph.get(file) ?? []) visit(next, [...trail, file]); visiting.delete(file); done.add(file); }
for (const file of files) visit(file, []);
const manifest = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
for (const name of Object.keys({ ...manifest.dependencies, ...manifest.devDependencies })) if (/sigma|graphology|deck\.gl|umap|next$|redux/.test(name)) failures.push(`Out-of-scope dependency: ${name}`);
for (const file of ['package-lock.json', 'pnpm-lock.yaml']) if (existsSync(path.join(root, file))) failures.push(`Mixed package manager: ${file}`);
if (failures.length) { console.error(failures.join('\n')); process.exitCode = 1; } else console.log(`Boundaries passed: ${files.length} source files, no private feature imports/cycles/unsafe transport.`);
