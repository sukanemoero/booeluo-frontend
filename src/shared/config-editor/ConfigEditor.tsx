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
import type { ConfigResourceKind } from './validator.ts';

const CAPABILITIES = ['chat', 'embeddings', 'image_generation', 'vision', 'speech_to_text', 'text_to_speech', 'content_rating', 'regions', 'rerank'] as const;
const MODALITIES = ['text', 'image', 'audio', 'video'] as const;

type FieldDef =
  | { key: string; label: string; type: 'string'; placeholder?: string }
  | { key: string; label: string; type: 'enum'; options: readonly string[] }
  | { key: string; label: string; type: 'integer'; min?: number; max?: number }
  | { key: string; label: string; type: 'number'; min?: number; max?: number }
  | { key: string; label: string; type: 'boolean' }
  | { key: string; label: string; type: 'multiselect'; options: readonly string[] };

const SCHEMA_FIELDS: Record<ConfigResourceKind, readonly FieldDef[]> = {
  connection: [
    { key: 'protocol', label: '協定', type: 'enum', options: ['https-json', 'http-json'] },
    { key: 'provider', label: '供應商類型', type: 'enum', options: ['openai_compatible', 'openrouter', 'groq', 'litellm', 'ollama', 'vllm', 'custom'] },
    { key: 'dialect', label: 'API 方言', type: 'enum', options: ['openai_v1', 'ollama_native'] },
    { key: 'auth', label: '認證方式', type: 'enum', options: ['bearer', 'api_key_header'] },
    { key: 'auth_header_name', label: 'API Key Header 名稱', type: 'string', placeholder: 'x-api-key' },
    { key: 'endpoint', label: 'Endpoint URL', type: 'string', placeholder: 'https://api.example.com/v1（Ollama Native 不加 /api 或 /v1）' },
    { key: 'endpoint_policy', label: '端點政策', type: 'enum', options: ['public', 'private_approved'] },
    { key: 'credential_ref', label: '憑證參照（唯讀/自動綁定）', type: 'string', placeholder: 'security:conn-name' },
    { key: 'credential_version', label: '憑證版本', type: 'integer', min: 1, max: 1000000 },
    { key: 'capabilities', label: '支援能力', type: 'multiselect', options: CAPABILITIES },
    { key: 'connect_timeout_seconds', label: '連線逾時（秒）', type: 'integer', min: 1, max: 30 },
    { key: 'read_timeout_seconds', label: '讀取逾時（秒）', type: 'integer', min: 1, max: 120 },
    { key: 'max_request_bytes', label: '最大請求大小（bytes）', type: 'integer', min: 1024, max: 16777216 },
    { key: 'rate_limit_rpm', label: '速率上限（RPM）', type: 'integer', min: 1, max: 100000 },
    { key: 'max_concurrency', label: '最大併發', type: 'integer', min: 1, max: 256 },
    { key: 'zero_data_retention', label: 'Zero Data Retention', type: 'boolean' },
    { key: 'enabled', label: '啟用連線', type: 'boolean' },
  ],
  model: [
    { key: 'model_code', label: 'Model ID / Code', type: 'string', placeholder: 'gpt-4o-mini' },
    { key: 'display_name', label: '顯示名稱', type: 'string' },
    { key: 'upstream_revision', label: '上游修訂版', type: 'string' },
    { key: 'capabilities', label: '能力', type: 'multiselect', options: CAPABILITIES },
    { key: 'modalities', label: '模態', type: 'multiselect', options: MODALITIES },
    { key: 'context_window', label: 'Context Window', type: 'integer', min: 1, max: 1048576 },
    { key: 'max_output_tokens', label: 'Max Output Tokens', type: 'integer', min: 1, max: 1048576 },
    { key: 'embedding_dimensions', label: 'Embedding 維度', type: 'integer', min: 1, max: 65536 },
    { key: 'vector_space_id', label: 'Vector Space ID', type: 'string' },
    { key: 'preprocessing_version', label: '前處理版本', type: 'string' },
    { key: 'content_rating_contract', label: '分級契約', type: 'string' },
  ],
  profile: [
    { key: 'schema_version', label: 'Schema 版本', type: 'integer', min: 1, max: 1 },
    { key: 'workflow_contract', label: 'Workflow 契約', type: 'enum', options: ['analysis', 'search'] },
    { key: 'workflow_version', label: 'Workflow 版本', type: 'integer', min: 1, max: 1 },
  ],
  strategy: [
    { key: 'semantics_version', label: 'Semantics 版本', type: 'integer', min: 1, max: 1 },
    { key: 'timeout_seconds', label: '逾時（秒）', type: 'integer', min: 1, max: 120 },
    { key: 'max_attempts', label: '最大重試次數', type: 'integer', min: 1, max: 5 },
    { key: 'selection', label: '選取策略', type: 'enum', options: ['ordered', 'primary_only'] },
    { key: 'retry_backoff_ms', label: '重試退避（ms）', type: 'integer', min: 0, max: 60000 },
    { key: 'max_concurrency', label: '最大併發', type: 'integer', min: 1, max: 16 },
    { key: 'budget_tokens', label: 'Token 預算', type: 'integer', min: 1, max: 1048576 },
  ],
};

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

  const fields = SCHEMA_FIELDS[state.kind];
  const knownKeys = new Set(fields.map(f => f.key));
  const extraEntries = Object.entries(state.canonical).filter(([k]) => !knownKeys.has(k));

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
      {state.kind === 'connection' && state.canonical.dialect === 'ollama_native' && (
        <p className="small">Ollama Native 使用 /api/chat 與 /api/embed，Endpoint 請填寫伺服器基礎網址。支援結構化生成及文字 Embedding；不支援圖片 Embedding 或 Rerank。HTTP 僅允許部署政策核准的 loopback，且不得附帶憑證。</p>
      )}

      {state.mode === 'normal' ? (
        <div className="form-grid">
          {fields.map(f => {
            const val = state.canonical[f.key];
            if (f.type === 'enum') {
              return (
                <label key={f.key}>
                  {f.label}
                  <select
                    disabled={readOnly}
                    value={typeof val === 'string' ? val : ''}
                    onChange={e => onChange(updateCanonicalField(state, f.key, e.target.value || undefined))}
                  >
                    <option value="">（未設定）</option>
                    {f.options.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                    {typeof val === 'string' && val && !f.options.includes(val) && (
                      <option value={val}>{val}（不支援的舊值）</option>
                    )}
                  </select>
                </label>
              );
            }
            if (f.type === 'boolean') {
              return (
                <label key={f.key}>
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={val === true}
                    onChange={e => onChange(updateCanonicalField(state, f.key, e.target.checked))}
                  />{' '}{f.label}
                </label>
              );
            }
            if (f.type === 'multiselect') {
              const selected = Array.isArray(val) ? (val as string[]) : [];
              return (
                <fieldset key={f.key}>
                  <legend>{f.label}</legend>
                  <div className="compact-toolbar">
                    {f.options.map(opt => (
                      <label key={opt}>
                        <input
                          type="checkbox"
                          disabled={readOnly}
                          checked={selected.includes(opt)}
                          onChange={e => {
                            const next = e.target.checked
                              ? [...new Set([...selected, opt])]
                              : selected.filter(x => x !== opt);
                            onChange(updateCanonicalField(state, f.key, next.length > 0 ? next : undefined));
                          }}
                        /> {opt}
                      </label>
                    ))}
                  </div>
                </fieldset>
              );
            }
            if (f.type === 'integer' || f.type === 'number') {
              return (
                <label key={f.key}>
                  {f.label}
                  <input
                    type="number"
                    min={f.min}
                    max={f.max}
                    step={f.type === 'integer' ? 1 : 'any'}
                    readOnly={readOnly}
                    value={typeof val === 'number' ? String(val) : (typeof val === 'string' ? val : '')}
                    onChange={e => {
                      const raw = e.target.value;
                      if (raw === '') { onChange(updateCanonicalField(state, f.key, undefined)); return; }
                      const n = Number(raw);
                      onChange(updateCanonicalField(state, f.key, Number.isFinite(n) ? n : raw));
                    }}
                  />
                </label>
              );
            }
            return (
              <label key={f.key}>
                {f.label}
                <input
                  type="text"
                  readOnly={readOnly}
                  placeholder={f.placeholder}
                  value={typeof val === 'string' ? val : (val === undefined ? '' : JSON.stringify(val))}
                  onChange={e => onChange(updateCanonicalField(state, f.key, e.target.value || undefined))}
                />
              </label>
            );
          })}

          {extraEntries.length > 0 && (
            <details open>
              <summary>進階／未定義欄位（保留原值，不會自動丟棄）</summary>
              {extraEntries.map(([k, v]) => (
                <label key={k}>
                  {k}
                  <input
                    type="text"
                    readOnly={readOnly}
                    value={typeof v === 'string' ? v : JSON.stringify(v)}
                    onChange={e => {
                      const raw = e.target.value;
                      if (raw === '') { onChange(updateCanonicalField(state, k, undefined)); return; }
                      try {
                        onChange(updateCanonicalField(state, k, JSON.parse(raw)));
                      } catch {
                        onChange(updateCanonicalField(state, k, raw));
                      }
                    }}
                  />
                </label>
              ))}
            </details>
          )}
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
