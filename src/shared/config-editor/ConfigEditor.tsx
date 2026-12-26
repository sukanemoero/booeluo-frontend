import { useState } from 'react';
import {
  exportDraft,
  redoDraft,
  switchEditorMode,
  undoDraft,
  updateCanonicalField,
  updateRawText,
  type ConfigDraftState,
  type EditorMode,
} from './state.ts';

export function ConfigEditor({
  state,
  onChange,
  readOnly = false,
}: {
  state: ConfigDraftState;
  onChange: (next: ConfigDraftState) => void;
  readOnly?: boolean;
}) {
  const [notice, setNotice] = useState<string | null>(null);
  const [exported, setExported] = useState<string | null>(null);

  const handleMode = (nextMode: EditorMode) => {
    const res = switchEditorMode(state, nextMode);
    setNotice(res.blockedReason);
    onChange(res.state);
  };

  return (
    <div className="panel panel-body">
      <div className="compact-toolbar">
        <label>
          編輯模式{' '}
          <select
            aria-label="編輯模式"
            value={state.mode}
            onChange={e => handleMode(e.target.value as EditorMode)}
          >
            <option value="normal">Normal</option>
            <option value="json">JSON</option>
            <option value="yaml">YAML</option>
          </select>
        </label>
        <button type="button" className="button small-button" disabled={readOnly || state.historyIndex <= 0} onClick={() => onChange(undoDraft(state))}>復原</button>
        <button type="button" className="button small-button" disabled={readOnly || state.historyIndex >= state.history.length - 1} onClick={() => onChange(redoDraft(state))}>重做</button>
        <button type="button" className="button small-button" onClick={() => setExported(exportDraft(state, 'json'))}>匯出 JSON（已去敏）</button>
        <button type="button" className="button small-button" onClick={() => setExported(exportDraft(state, 'yaml'))}>匯出 YAML（已去敏）</button>
      </div>

      {notice && <p role="alert" className="small">{notice}</p>}

      {state.mode === 'normal' ? (
        <div className="form-grid">
          {Object.entries(state.canonical).map(([k, v]) => (
            <label key={k}>
              {k}
              <input
                type="text"
                readOnly={readOnly}
                value={typeof v === 'string' ? v : JSON.stringify(v)}
                onChange={e => {
                  const raw = e.target.value;
                  if (typeof v === 'number') {
                    const n = Number(raw);
                    onChange(updateCanonicalField(state, k, raw === '' ? undefined : (Number.isFinite(n) ? n : raw)));
                  } else if (typeof v === 'boolean') {
                    onChange(updateCanonicalField(state, k, raw === 'true' ? true : raw === 'false' ? false : raw));
                  } else if (typeof v === 'object' && v !== null) {
                    try {
                      onChange(updateCanonicalField(state, k, JSON.parse(raw)));
                    } catch {
                      onChange(updateCanonicalField(state, k, raw));
                    }
                  } else {
                    onChange(updateCanonicalField(state, k, raw));
                  }
                }}
              />
            </label>
          ))}
        </div>
      ) : (
        <textarea
          aria-label={`${state.mode.toUpperCase()} 設定內容`}
          rows={14}
          readOnly={readOnly}
          spellCheck={false}
          value={state.rawText}
          onChange={e => onChange(updateRawText(state, e.target.value))}
        />
      )}

      {state.diagnostics.length > 0 && (
        <div role="alert">
          <h4>驗證訊息（{state.diagnostics.length}）</h4>
          <ul>
            {state.diagnostics.map((d, i) => (
              <li key={`${d.code}-${d.path}-${i}`} className="small">
                <code>{d.path}</code>
                {d.line ? ` (L${d.line}:${d.column ?? 1})` : ''}: {d.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {exported && (
        <details open>
          <summary>匯出預覽（已移除憑證與 TLS 參照）</summary>
          <pre>{exported}</pre>
        </details>
      )}
    </div>
  );
}
