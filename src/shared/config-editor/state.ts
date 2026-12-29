import { formatJson, parseStrictJson, type ConfigDiagnostic } from './json-codec.ts';
import { formatYaml, parseStrictYaml } from './yaml-codec.ts';
import { redactForExport, validateConfig, type ConfigResourceKind, type ValidateConfigOptions } from './validator.ts';

export type EditorMode = 'normal' | 'json' | 'yaml';

export type ConfigDraftState = Readonly<{
  kind: ConfigResourceKind;
  mode: EditorMode;
  canonical: Record<string, unknown>;
  rawText: string;
  parseValid: boolean;
  diagnostics: readonly ConfigDiagnostic[];
  history: readonly Record<string, unknown>[];
  historyIndex: number;
  validationOptions?: ValidateConfigOptions;
}>;

/** Compare all nested configuration fields, preserving array order. */
export function configFingerprint(value: Record<string, unknown>): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      return Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
    }
    return item;
  });
}

export function createDraftState(kind: ConfigResourceKind, initial: Record<string, unknown>, validationOptions?: ValidateConfigOptions): ConfigDraftState {
  const cloned = JSON.parse(JSON.stringify(initial)) as Record<string, unknown>;
  return {
    kind,
    mode: 'normal',
    canonical: cloned,
    rawText: formatJson(cloned),
    parseValid: true,
    diagnostics: validateConfig(kind, cloned, validationOptions),
    history: [cloned],
    historyIndex: 0,
    ...(validationOptions ? { validationOptions } : {}),
  };
}

export function switchEditorMode(state: ConfigDraftState, nextMode: EditorMode): Readonly<{ state: ConfigDraftState; blockedReason: string | null }> {
  if (nextMode === state.mode) return { state, blockedReason: null };
  if (!state.parseValid) {
    return {
      state,
      blockedReason: '目前語法有誤，請先修正語法錯誤後再切換模式，以免遺失未儲存內容。',
    };
  }
  const rawText = nextMode === 'yaml' ? formatYaml(state.canonical) : formatJson(state.canonical);
  if (nextMode === 'yaml') {
    const roundTrip = parseStrictYaml(rawText);
    if (!roundTrip.ok || configFingerprint(roundTrip.value) !== configFingerprint(state.canonical)) {
      return { state, blockedReason: '此設定無法無損轉換為目前支援的 YAML 格式；原始草稿已保留。' };
    }
  }
  return {
    state: { ...state, mode: nextMode, rawText },
    blockedReason: null,
  };
}

export function updateRawText(state: ConfigDraftState, text: string): ConfigDraftState {
  const parsed = state.mode === 'yaml' ? parseStrictYaml(text) : parseStrictJson(text);
  if (!parsed.ok) {
    return { ...state, rawText: text, parseValid: false, diagnostics: parsed.diagnostics };
  }
  const diags = validateConfig(state.kind, parsed.value, state.validationOptions);
  const nextHistory = state.history.slice(0, state.historyIndex + 1);
  nextHistory.push(parsed.value);
  return {
    ...state,
    canonical: parsed.value,
    rawText: text,
    parseValid: true,
    diagnostics: diags,
    history: nextHistory.slice(-40),
    historyIndex: Math.min(nextHistory.length - 1, 39),
  };
}

export function updateCanonicalField(state: ConfigDraftState, key: string, value: unknown): ConfigDraftState {
  // A form edit must never discard an invalid, still-in-progress code document.
  if (!state.parseValid) return state;
  const next = { ...state.canonical };
  if (value === undefined) delete next[key];
  else next[key] = value;
  const diags = validateConfig(state.kind, next, state.validationOptions);
  const nextHistory = state.history.slice(0, state.historyIndex + 1);
  nextHistory.push(next);
  return {
    ...state,
    canonical: next,
    rawText: state.mode === 'yaml' ? formatYaml(next) : formatJson(next),
    parseValid: true,
    diagnostics: diags,
    history: nextHistory.slice(-40),
    historyIndex: Math.min(nextHistory.length - 1, 39),
  };
}

export function undoDraft(state: ConfigDraftState): ConfigDraftState {
  if (state.historyIndex <= 0) return state;
  const idx = state.historyIndex - 1;
  const canonical = state.history[idx]!;
  return {
    ...state,
    canonical,
    rawText: state.mode === 'yaml' ? formatYaml(canonical) : formatJson(canonical),
    parseValid: true,
    diagnostics: validateConfig(state.kind, canonical, state.validationOptions),
    historyIndex: idx,
  };
}

export function redoDraft(state: ConfigDraftState): ConfigDraftState {
  if (state.historyIndex >= state.history.length - 1) return state;
  const idx = state.historyIndex + 1;
  const canonical = state.history[idx]!;
  return {
    ...state,
    canonical,
    rawText: state.mode === 'yaml' ? formatYaml(canonical) : formatJson(canonical),
    parseValid: true,
    diagnostics: validateConfig(state.kind, canonical, state.validationOptions),
    historyIndex: idx,
  };
}

export function discardInvalidRawChanges(state: ConfigDraftState): ConfigDraftState {
  if (state.parseValid) return state;
  return {
    ...state,
    rawText: state.mode === 'yaml' ? formatYaml(state.canonical) : formatJson(state.canonical),
    parseValid: true,
    diagnostics: validateConfig(state.kind, state.canonical, state.validationOptions),
  };
}

export function exportDraft(state: ConfigDraftState, format: 'json' | 'yaml'): string {
  const safe = redactForExport(state.canonical);
  return format === 'yaml' ? formatYaml(safe) : formatJson(safe);
}

export function computeDiff(base: Record<string, unknown>, draft: Record<string, unknown>): readonly string[] {
  const lines: string[] = [];
  const keys = new Set([...Object.keys(base), ...Object.keys(draft)]);
  for (const k of [...keys].sort()) {
    const a = JSON.stringify(base[k]);
    const b = JSON.stringify(draft[k]);
    if (a !== b) {
      lines.push(`${k}: ${a ?? '<unset>'} -> ${b ?? '<unset>'}`);
    }
  }
  return lines;
}
