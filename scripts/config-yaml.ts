/** Restricted YAML 1.2 config subset: maps, scalar lists and JSON-compatible scalars.
 * No tags, aliases, anchors, merge keys, directives, duplicate keys or multiline scalars.
 * Bounded depth and line count; output is still validated by parseConfig.
 */
export function parseConfigYaml(source: string): unknown {
  if (Buffer.byteLength(source) > 65536) throw new Error('YAML config exceeds 64 KiB.');
  type Line = { indent: number; value: string; number: number };
  const fail = (n: number): never => { throw new Error(`Invalid or unsupported YAML at line ${n}. Use spaces, mappings and scalar lists.`); };
  const lines: Line[] = [];
  for (const [index, raw] of source.replace(/^\uFEFF/, '').split(/\r?\n/).entries()) {
    if (/[\u0000-\u001f\u007f]/.test(raw)) fail(index + 1);
    let quote = ''; let end = raw.length;
    for (let i = 0; i < raw.length; i++) {
      const c = raw[i];
      if (quote === '"' && c === '\\') { i++; continue; }
      if (quote === "'" && c === "'" && raw[i + 1] === "'") { i++; continue; }
      if (quote) { if (c === quote) quote = ''; continue; }
      if ((c === '"' || c === "'") && (i === 0 || /[ :\-]/.test(raw[i - 1] ?? ''))) quote = c;
      else if (c === '#' && (i === 0 || raw[i - 1] === ' ')) { end = i; break; }
    }
    if (quote) fail(index + 1);
    const text = raw.slice(0, end).trimEnd();
    if (!text.trim()) continue;
    const indent = text.length - text.trimStart().length;
    lines.push({ indent, value: text.trimStart(), number: index + 1 });
  }
  if (!lines.length || lines.length > 2000 || lines[0]?.indent !== 0) fail(lines[0]?.number ?? 1);
  let position = 0;
  function scalar(raw: string, n: number): unknown {
    if (raw.startsWith('"')) { try { const v: unknown = JSON.parse(raw); if (typeof v === 'string') return v; } catch { /* reject below */ } return fail(n); }
    if (raw.startsWith("'")) { if (!/^'(?:[^']|'')*'$/.test(raw)) return fail(n); return raw.slice(1, -1).replaceAll("''", "'"); }
    if (raw === 'true' || raw === 'false') return raw === 'true';
    if (raw === 'null' || raw === '~') return null;
    if (/^-?(?:0|[1-9][0-9]*)$/.test(raw)) { const v = Number(raw); if (!Number.isSafeInteger(v)) return fail(n); return v; }
    // JSON flow lists of scalars only. Prefer block lists for ordinary YAML.
    if (raw.startsWith('[')) { try { const v: unknown = JSON.parse(raw); if (Array.isArray(v) && v.every((x: unknown) => x === null || ['string','boolean','number'].includes(typeof x))) return v; } catch { /* reject below */ } return fail(n); }
    if (!raw || /^[!&*|>%@`?{}\[\],#]/.test(raw) || /:\s|\s[!&*]|[\[\]{}]/.test(raw) || /^(?:---|\.\.\.|<<)(?:\s|$)/.test(raw)) return fail(n);
    return raw;
  }
  function block(indent: number, depth: number): unknown {
    if (depth > 12) return fail(lines[position]?.number ?? 1);
    const list = lines[position]?.value.startsWith('- ');
    const values: unknown[] = [];
    const map: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    while (position < lines.length) {
      const line = lines[position]!;
      if (line.indent < indent) break;
      if (line.indent !== indent) return fail(line.number);
      position++;
      if (list) {
        if (!line.value.startsWith('- ')) return fail(line.number);
        values.push(scalar(line.value.slice(2).trim(), line.number));
        continue;
      }
      const m = /^([A-Za-z_][A-Za-z0-9_-]*):(?: +(.*))?$/.exec(line.value);
      if (!m?.[1] || ['__proto__','prototype','constructor'].includes(m[1]) || Object.hasOwn(map, m[1])) return fail(line.number);
      const next = lines[position];
      if (m[2] !== undefined && m[2] !== '') map[m[1]] = scalar(m[2], line.number);
      else {
        if (!next || next.indent <= indent) return fail(line.number);
        map[m[1]] = block(next.indent, depth + 1);
      }
    }
    return list ? values : map;
  }
  const result = block(0, 0);
  if (position !== lines.length) fail(lines[position]?.number ?? 1);
  return result;
}
