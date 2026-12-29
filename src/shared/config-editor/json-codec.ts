export type ConfigDiagnostic = Readonly<{
  severity: 'error' | 'warning';
  code: string;
  message: string;
  path: string;
  line?: number;
  column?: number;
}>;

export type ParseResult =
  | Readonly<{ ok: true; value: Record<string, unknown>; diagnostics: readonly ConfigDiagnostic[] }>
  | Readonly<{ ok: false; diagnostics: readonly ConfigDiagnostic[] }>;

const MAX_BYTES = 128 * 1024;
const MAX_DEPTH = 12;

function lineCol(src: string, index: number): { line: number; column: number } {
  let line = 1;
  let column = 1;
  for (let i = 0; i < index && i < src.length; i++) {
    if (src[i] === '\n') { line++; column = 1; } else { column++; }
  }
  return { line, column };
}

function escapePointer(key: string): string {
  return key.replace(/~/g, '~0').replace(/\//g, '~1');
}

/** Strict JSON parser that detects duplicate object keys and reports exact line/column/pointer. */
export function parseStrictJson(text: string): ParseResult {
  if (text.length > MAX_BYTES) {
    return { ok: false, diagnostics: [{ severity: 'error', code: 'size_limit', message: 'JSON exceeds maximum size (128 KiB).', path: '/' }] };
  }
  let pos = 0;
  const diags: ConfigDiagnostic[] = [];

  const skipWs = () => {
    while (pos < text.length && (text[pos] === ' ' || text[pos] === '\t' || text[pos] === '\n' || text[pos] === '\r')) pos++;
  };

  const errAt = (code: string, message: string, path: string, idx = pos): ConfigDiagnostic => {
    const lc = lineCol(text, idx);
    return { severity: 'error', code, message, path, line: lc.line, column: lc.column };
  };

  const parseString = (path: string): string | null => {
    const start = pos;
    if (text[pos] !== '"') { diags.push(errAt('syntax', 'Expected string.', path, start)); return null; }
    pos++;
    while (pos < text.length) {
      const ch = text[pos];
      if (ch === '\\') {
        pos += 2;
        if (pos > text.length) { diags.push(errAt('syntax', 'Unterminated escape sequence.', path, start)); return null; }
        continue;
      }
      if (ch === '"') {
        const slice = text.slice(start, pos + 1);
        pos++;
        try { return JSON.parse(slice) as string; } catch {
          diags.push(errAt('syntax', 'Invalid string escape.', path, start));
          return null;
        }
      }
      if (ch !== undefined && ch.charCodeAt(0) < 0x20) {
        diags.push(errAt('syntax', 'Unescaped control character in string.', path, pos));
        return null;
      }
      pos++;
    }
    diags.push(errAt('syntax', 'Unterminated string.', path, start));
    return null;
  };

  const parseValue = (path: string, depth: number): unknown => {
    if (depth > MAX_DEPTH) { diags.push(errAt('depth_limit', `Nesting exceeds maximum depth (${MAX_DEPTH}).`, path)); return undefined; }
    skipWs();
    const ch = text[pos];
    if (ch === undefined) { diags.push(errAt('syntax', 'Unexpected end of JSON.', path)); return undefined; }
    if (ch === '"') return parseString(path);
    if (ch === '{') {
      pos++;
      const obj: Record<string, unknown> = {};
      const seen = new Set<string>();
      skipWs();
      if (text[pos] === '}') { pos++; return obj; }
      while (pos < text.length) {
        skipWs();
        const keyStart = pos;
        const key = parseString(path);
        if (key === null) return undefined;
        const childPath = path === '/' ? `/${escapePointer(key)}` : `${path}/${escapePointer(key)}`;
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
          diags.push(errAt('forbidden_key', `Forbidden key "${key}".`, childPath, keyStart));
          return undefined;
        }
        if (seen.has(key)) {
          diags.push(errAt('duplicate_key', `Duplicate key "${key}".`, childPath, keyStart));
        }
        seen.add(key);
        skipWs();
        if (text[pos] !== ':') { diags.push(errAt('syntax', 'Expected ":" after object key.', childPath)); return undefined; }
        pos++;
        const val = parseValue(childPath, depth + 1);
        if (diags.length > 0 && val === undefined) return undefined;
        obj[key] = val;
        skipWs();
        if (text[pos] === '}') { pos++; return obj; }
        if (text[pos] !== ',') { diags.push(errAt('syntax', 'Expected "," or "}" in object.', path)); return undefined; }
        pos++;
      }
      diags.push(errAt('syntax', 'Unterminated object.', path));
      return undefined;
    }
    if (ch === '[') {
      pos++;
      const arr: unknown[] = [];
      skipWs();
      if (text[pos] === ']') { pos++; return arr; }
      let idx = 0;
      while (pos < text.length) {
        const childPath = `${path === '/' ? '' : path}/${idx}`;
        const val = parseValue(childPath, depth + 1);
        if (diags.length > 0 && val === undefined) return undefined;
        arr.push(val);
        idx++;
        skipWs();
        if (text[pos] === ']') { pos++; return arr; }
        if (text[pos] !== ',') { diags.push(errAt('syntax', 'Expected "," or "]" in array.', path)); return undefined; }
        pos++;
      }
      diags.push(errAt('syntax', 'Unterminated array.', path));
      return undefined;
    }
    const rest = text.slice(pos);
    const numMatch = rest.match(/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/);
    if (numMatch) {
      const token = numMatch[0];
      const n = Number(token);
      if (!Number.isFinite(n)) { diags.push(errAt('invalid_number', 'Non-finite number is not allowed.', path)); return undefined; }
      pos += token.length;
      return n;
    }
    if (rest.startsWith('true')) { pos += 4; return true; }
    if (rest.startsWith('false')) { pos += 5; return false; }
    if (rest.startsWith('null')) { pos += 4; return null; }
    diags.push(errAt('syntax', `Unexpected token "${rest.slice(0, 12)}".`, path));
    return undefined;
  };

  const value = parseValue('/', 0);
  skipWs();
  if (diags.length === 0 && pos < text.length) {
    diags.push(errAt('syntax', 'Unexpected trailing content after JSON value.', '/'));
  }
  if (diags.length > 0) return { ok: false, diagnostics: diags };
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, diagnostics: [{ severity: 'error', code: 'root_type', message: 'Root configuration must be a JSON object.', path: '/', line: 1, column: 1 }] };
  }
  return { ok: true, value: value as Record<string, unknown>, diagnostics: [] };
}

export function formatJson(value: Record<string, unknown>): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}
