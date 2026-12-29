import type { ConfigDiagnostic, ParseResult } from './json-codec.ts';

const MAX_BYTES = 128 * 1024;
const MAX_DEPTH = 12;

function escapePointer(key: string): string {
  return key.replace(/~/g, '~0').replace(/\//g, '~1');
}

function parseScalar(raw: string, line: number, path: string): { ok: true; value: unknown } | { ok: false; diag: ConfigDiagnostic } {
  const s = raw.trim();
  if (s === '' || s === 'null' || s === '~') return { ok: true, value: null };
  if (s === 'true') return { ok: true, value: true };
  if (s === 'false') return { ok: true, value: false };
  if (/^[+-]?\.(?:inf|Inf|INF)$/.test(s) || /^\.(?:nan|NaN|NAN)$/.test(s)) {
    return { ok: false, diag: { severity: 'error', code: 'yaml_nonfinite', message: 'Non-finite YAML number is not allowed.', path, line, column: 1 } };
  }
  if (/^[!&*]/.test(s)) {
    return { ok: false, diag: { severity: 'error', code: 'yaml_unsafe_syntax', message: 'YAML tags, anchors, and aliases are not allowed.', path, line, column: 1 } };
  }
  if (s.startsWith('"')) {
    try {
      const parsed = JSON.parse(s);
      if (typeof parsed === 'string') return { ok: true, value: parsed };
    } catch { /* fall through */ }
    return { ok: false, diag: { severity: 'error', code: 'yaml_string', message: 'Invalid double-quoted YAML string.', path, line, column: 1 } };
  }
  if (s.startsWith("'")) {
    if (s.length >= 2 && s.endsWith("'")) {
      return { ok: true, value: s.slice(1, -1).replace(/''/g, "'") };
    }
    return { ok: false, diag: { severity: 'error', code: 'yaml_string', message: 'Unterminated single-quoted YAML string.', path, line, column: 1 } };
  }
  if (/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/.test(s)) {
    const n = Number(s);
    if (!Number.isFinite(n)) {
      return { ok: false, diag: { severity: 'error', code: 'yaml_nonfinite', message: 'Number exceeds safe range.', path, line, column: 1 } };
    }
    return { ok: true, value: n };
  }
  if (s.startsWith('[') && s.endsWith(']')) {
    try {
      const parsed = JSON.parse(s);
      if (Array.isArray(parsed)) return { ok: true, value: parsed };
    } catch {
      return { ok: false, diag: { severity: 'error', code: 'yaml_array', message: 'Invalid inline YAML array (use JSON syntax or block sequence).', path, line, column: 1 } };
    }
  }
  if (s.startsWith('{') && s.endsWith('}')) {
    try {
      const parsed = JSON.parse(s);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return { ok: true, value: parsed };
    } catch {
      return { ok: false, diag: { severity: 'error', code: 'yaml_object', message: 'Invalid inline YAML mapping (use JSON syntax or block mapping).', path, line, column: 1 } };
    }
  }
  return { ok: true, value: s };
}

function stripComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '\\' && inDouble) { i++; continue; }
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === '#' && !inSingle && !inDouble && (i === 0 || line[i - 1] === ' ' || line[i - 1] === '\t')) {
      return line.slice(0, i).trimEnd();
    }
  }
  return line;
}

function splitYamlKeyValue(text: string): { rawKey: string; rest: string } | null {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\' && inDouble) { i++; continue; }
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (ch === ':' && !inSingle && !inDouble && (i + 1 === text.length || text[i + 1] === ' ' || text[i + 1] === '\t')) {
      return { rawKey: text.slice(0, i).trim(), rest: text.slice(i + 1).trim() };
    }
  }
  return null;
}

type Line = { num: number; indent: number; text: string };

/** Strict single-document YAML 1.2 safe JSON-compatible subset parser.
 * Rejects multi-doc, duplicate keys, unsafe tags, anchors/aliases, merge keys (<<),
 * tabs in indentation, non-string keys, and non-finite numbers. */
export function parseStrictYaml(input: string): ParseResult {
  if (input.length > MAX_BYTES) {
    return { ok: false, diagnostics: [{ severity: 'error', code: 'size_limit', message: 'YAML exceeds maximum size (128 KiB).', path: '/' }] };
  }
  const rawLines = input.split(/\r?\n/);
  const lines: Line[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i] ?? '';
    const lineNum = i + 1;
    if (/^\t+/.test(raw) || /^ +\t/.test(raw)) {
      return { ok: false, diagnostics: [{ severity: 'error', code: 'yaml_tab', message: 'Tabs are not allowed in YAML indentation.', path: '/', line: lineNum, column: 1 }] };
    }
    const stripped = stripComment(raw);
    const trimmed = stripped.trim();
    if (!trimmed) continue;
    if (trimmed === '---' || trimmed === '...') {
      if (lines.length > 0 || trimmed === '...') {
        return { ok: false, diagnostics: [{ severity: 'error', code: 'yaml_multidoc', message: 'Only a single YAML document is allowed.', path: '/', line: lineNum, column: 1 }] };
      }
      continue;
    }
    const indent = stripped.length - stripped.trimStart().length;
    lines.push({ num: lineNum, indent, text: trimmed });
  }
  if (lines.length === 0) return { ok: true, value: {}, diagnostics: [] };

  let idx = 0;
  const parseBlock = (expectedIndent: number, path: string, depth: number): { ok: true; value: unknown } | { ok: false; diagnostics: ConfigDiagnostic[] } => {
    if (depth > MAX_DEPTH) {
      return { ok: false, diagnostics: [{ severity: 'error', code: 'depth_limit', message: `Nesting exceeds maximum depth (${MAX_DEPTH}).`, path, line: lines[idx]?.num ?? 1, column: 1 }] };
    }
    const first = lines[idx];
    if (!first) return { ok: true, value: null };
    if (first.text.startsWith('- ') || first.text === '-') {
      const arr: unknown[] = [];
      let itemIdx = 0;
      while (idx < lines.length && lines[idx]!.indent === expectedIndent && (lines[idx]!.text.startsWith('- ') || lines[idx]!.text === '-')) {
        const cur = lines[idx]!;
        const rest = cur.text === '-' ? '' : cur.text.slice(2).trim();
        const childPath = `${path === '/' ? '' : path}/${itemIdx}`;
        idx++;
        if (rest === '') {
          if (idx < lines.length && lines[idx]!.indent > expectedIndent) {
            const nested = parseBlock(lines[idx]!.indent, childPath, depth + 1);
            if (!nested.ok) return nested;
            arr.push(nested.value);
          } else {
            arr.push(null);
          }
        } else if (rest.includes(': ') || rest.endsWith(':')) {
          const synthetic: Line = { num: cur.num, indent: expectedIndent + 2, text: rest };
          lines.splice(idx, 0, synthetic);
          const nested = parseBlock(expectedIndent + 2, childPath, depth + 1);
          if (!nested.ok) return nested;
          arr.push(nested.value);
        } else {
          const scalar = parseScalar(rest, cur.num, childPath);
          if (!scalar.ok) return { ok: false, diagnostics: [scalar.diag] };
          arr.push(scalar.value);
        }
        itemIdx++;
      }
      return { ok: true, value: arr };
    }

    const obj: Record<string, unknown> = {};
    const seen = new Set<string>();
    while (idx < lines.length && lines[idx]!.indent === expectedIndent) {
      const cur = lines[idx]!;
      const kv = splitYamlKeyValue(cur.text);
      if (!kv || !kv.rawKey) {
        return { ok: false, diagnostics: [{ severity: 'error', code: 'yaml_syntax', message: `Expected "key: value" mapping entry.`, path, line: cur.num, column: cur.indent + 1 }] };
      }
      const { rawKey, rest } = kv;
      if (rawKey === '<<') {
        return { ok: false, diagnostics: [{ severity: 'error', code: 'yaml_merge_key', message: 'YAML merge keys (<<) are not allowed.', path, line: cur.num, column: cur.indent + 1 }] };
      }
      if (/^[!&*]/.test(rawKey)) {
        return { ok: false, diagnostics: [{ severity: 'error', code: 'yaml_unsafe_syntax', message: 'YAML tags, anchors, and aliases are not allowed.', path, line: cur.num, column: cur.indent + 1 }] };
      }
      let key = rawKey;
      if (rawKey.startsWith('"') && rawKey.endsWith('"')) {
        try {
          const parsedKey = JSON.parse(rawKey);
          if (typeof parsedKey !== 'string') throw new Error('not string');
          key = parsedKey;
        } catch {
          return { ok: false, diagnostics: [{ severity: 'error', code: 'yaml_string', message: 'Invalid double-quoted YAML key.', path, line: cur.num, column: cur.indent + 1 }] };
        }
      } else if (rawKey.startsWith("'") && rawKey.endsWith("'")) {
        key = rawKey.slice(1, -1).replace(/''/g, "'");
      }
      const childPath = path === '/' ? `/${escapePointer(key)}` : `${path}/${escapePointer(key)}`;
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        return { ok: false, diagnostics: [{ severity: 'error', code: 'forbidden_key', message: `Forbidden key "${key}".`, path: childPath, line: cur.num, column: cur.indent + 1 }] };
      }
      if (seen.has(key)) {
        return { ok: false, diagnostics: [{ severity: 'error', code: 'duplicate_key', message: `Duplicate key "${key}".`, path: childPath, line: cur.num, column: cur.indent + 1 }] };
      }
      seen.add(key);
      idx++;
      if (rest === '') {
        if (idx < lines.length && (lines[idx]!.indent > expectedIndent || (lines[idx]!.indent === expectedIndent && (lines[idx]!.text.startsWith('- ') || lines[idx]!.text === '-')))) {
          const nested = parseBlock(lines[idx]!.indent, childPath, depth + 1);
          if (!nested.ok) return nested;
          obj[key] = nested.value;
        } else {
          obj[key] = null;
        }
      } else {
        const scalar = parseScalar(rest, cur.num, childPath);
        if (!scalar.ok) return { ok: false, diagnostics: [scalar.diag] };
        obj[key] = scalar.value;
      }
    }
    return { ok: true, value: obj };
  };

  const result = parseBlock(lines[0]!.indent, '/', 0);
  if (!result.ok) return result;
  if (idx < lines.length) {
    return { ok: false, diagnostics: [{ severity: 'error', code: 'yaml_indent', message: 'Unexpected indentation.', path: '/', line: lines[idx]!.num, column: 1 }] };
  }
  if (result.value === null || typeof result.value !== 'object' || Array.isArray(result.value)) {
    return { ok: false, diagnostics: [{ severity: 'error', code: 'root_type', message: 'Root configuration must be a YAML mapping.', path: '/', line: 1, column: 1 }] };
  }
  return { ok: true, value: result.value as Record<string, unknown>, diagnostics: [] };
}

function formatYamlScalar(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean' || typeof value === 'number') return String(value);
  if (typeof value === 'string') {
    if (
      /^[A-Za-z0-9._/:+-]+$/.test(value)
      && !/^[+-]/.test(value)
      && !value.startsWith('.')
      && !['true', 'false', 'null', '~', 'yes', 'no', 'on', 'off'].includes(value.toLowerCase())
      && !/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/.test(value)
    ) {
      return value;
    }
    return JSON.stringify(value);
  }
  return JSON.stringify(value);
}

export function formatYaml(value: Record<string, unknown>, indent = 0): string {
  const pad = ' '.repeat(indent);
  const lines: string[] = [];
  for (const [k, v] of Object.entries(value)) {
    const key = /^[A-Za-z0-9_-]+$/.test(k) ? k : JSON.stringify(k);
    if (Array.isArray(v)) {
      if (v.length === 0) {
        lines.push(`${pad}${key}: []`);
      } else {
        lines.push(`${pad}${key}:`);
        for (const item of v) {
          if (item && typeof item === 'object' && !Array.isArray(item)) {
            const inner = formatYaml(item as Record<string, unknown>, indent + 4).trimEnd().split('\n');
            if (inner.length > 0) {
              lines.push(`${pad}  - ${inner[0]!.trimStart()}`);
              for (let i = 1; i < inner.length; i++) lines.push(inner[i]!);
            }
          } else {
            lines.push(`${pad}  - ${formatYamlScalar(item)}`);
          }
        }
      }
    } else if (v && typeof v === 'object') {
      const inner = formatYaml(v as Record<string, unknown>, indent + 2);
      if (inner.trim() === '') lines.push(`${pad}${key}: {}`);
      else {
        lines.push(`${pad}${key}:`);
        lines.push(inner.trimEnd());
      }
    } else {
      lines.push(`${pad}${key}: ${formatYamlScalar(v)}`);
    }
  }
  return lines.join('\n') + '\n';
}
