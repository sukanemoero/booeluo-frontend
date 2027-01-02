import { useState } from 'react';
import { Icon } from '../../shared/ui/Icon.tsx';
import {
  discardInvalidRawChanges,
  exportDraft,
  redoDraft,
  switchEditorMode,
  undoDraft,
  updateCanonicalField,
  updateRawText,
  type ConfigDraftState,
  type EditorMode,
} from '../../shared/config-editor/state.ts';
import type { CoreResource, CoreResourceKind } from '../core-registry/index.ts';
import {
  AUTH_OPTIONS,
  CAPABILITIES,
  DIALECT_OPTIONS,
  KIND_META,
  MODALITIES,
  PROTOCOL_OPTIONS,
  PROVIDER_OPTIONS,
  bindingRolesForContract,
  defaultBindingRoleForContract,
  type BindingDraft,
} from './types.ts';

export type DependencyOption = Readonly<{
  resource: CoreResource;
  revisionId: number | null;
}>;

export function GeneralForm({
  kind,
  nameDraft,
  onNameChange,
  draft,
  onDraftChange,
  bindings,
  onBindingsChange,
  dependencyId,
  onDependencyIdChange,
  connectionOptions,
  modelOptions,
  profileOptions,
  modeNotice,
  onModeNotice,
  bindingErrors = [],
  readOnly = false,
  children,
}: {
  kind: CoreResourceKind;
  nameDraft: string;
  onNameChange: (next: string) => void;
  draft: ConfigDraftState;
  onDraftChange: (next: ConfigDraftState) => void;
  bindings: readonly BindingDraft[];
  onBindingsChange: (next: BindingDraft[]) => void;
  dependencyId: string;
  onDependencyIdChange: (next: string) => void;
  connectionOptions: readonly DependencyOption[];
  modelOptions: readonly DependencyOption[];
  profileOptions: readonly DependencyOption[];
  modeNotice: string | null;
  onModeNotice: (msg: string | null) => void;
  bindingErrors?: readonly string[];
  readOnly?: boolean;
  children?: React.ReactNode;
}) {
  const [exported, setExported] = useState<string | null>(null);
  const [endpointBlurred, setEndpointBlurred] = useState(false);
  const meta = KIND_META[kind];
  const canonical = draft.canonical;
  const isHttp = canonical.protocol === 'http-json';
  // Only normal-mode presentation changes. All diagnostics still gate saving.
  const connectionDiagnostics = draft.diagnostics.filter(d => d.path !== '/endpoint');
  const endpointIssue = draft.diagnostics.find(d => d.path === '/endpoint');
  const emptyEndpoint = !canonical.endpoint;
  const showEndpointIssue = endpointIssue && (!emptyEndpoint || endpointBlurred || readOnly);
  const endpointMessage = emptyEndpoint ? '請填寫 Endpoint URL。'
    : endpointIssue?.code === 'protocol_mismatch' ? '網址開頭必須與所選的傳輸設定相符。'
    : endpointIssue?.code === 'insecure_http' ? 'HTTP 僅限政策允許的本機回送位址。'
    : '請填寫完整的 HTTP(S) 網址，勿包含帳密、查詢參數或片段。';

  const handleMode = (nextMode: EditorMode) => {
    const res = switchEditorMode(draft, nextMode);
    onModeNotice(res.blockedReason);
    onDraftChange(res.state);
  };

  const setField = (key: string, value: unknown) => {
    onDraftChange(updateCanonicalField(draft, key, value));
  };

  const toggleListItem = (key: string, value: string) => {
    const current = Array.isArray(canonical[key]) ? (canonical[key] as string[]) : [];
    const next = current.includes(value) ? current.filter(x => x !== value) : [...new Set([...current, value])];
    setField(key, next);
  };

  const selectedCapabilities = Array.isArray(canonical.capabilities) ? (canonical.capabilities as string[]) : [];
  const selectedModalities = Array.isArray(canonical.modalities) ? (canonical.modalities as string[]) : [];

  return (
    <>
      {/* Resource Name is always mounted outside Normal/JSON/YAML editor */}
      <section className="ai-section" aria-labelledby="ai-name-heading">
        <div className="ai-section-title">
          <h3 id="ai-name-heading">資源名稱</h3>
          <p>修改顯示名稱不會改變資源 ID、憑證參照、權限或既有的模型綁定。</p>
        </div>
        <div className="ai-field full">
          <label htmlFor="ai-resource-name">
            顯示名稱 <span className="muted" style={{ fontWeight: 400 }}>（必填）</span>
          </label>
          <input
            id="ai-resource-name"
            className="ai-input"
            type="text"
            maxLength={120}
            required
            readOnly={readOnly}
            value={nameDraft}
            placeholder={meta.namePlaceholder}
            onChange={e => onNameChange(e.target.value)}
          />
          <div className="ai-hint">此名稱可隨時修改，與上游 Model ID 分開管理。</div>
        </div>
      </section>

      {/* Dependencies are revision references, not keys in settings JSON/YAML. */}
      {kind === 'model' && (
        <section className="ai-section">
          <div className="ai-section-title"><h3>Connection</h3><p>選取確切的連線修訂；此參照獨立於設定文件。</p></div>
                  <div className="ai-field">
                    <label htmlFor="ai-model-conn">Connection（依名稱選取）</label>
                    <select
                      id="ai-model-conn"
                      className="ai-select"
                      disabled={readOnly}
                      value={dependencyId}
                      onChange={e => onDependencyIdChange(e.target.value)}
                    >
                      <option value="">請選擇 Connection 修訂</option>
                      {connectionOptions.map(opt => (
                        <option
                          key={`${opt.resource.id}-${opt.revisionId ?? 'none'}`}
                          value={opt.revisionId !== null ? String(opt.revisionId) : ''}
                          disabled={opt.revisionId === null}
                        >
                          {opt.resource.name}
                          {opt.revisionId !== null ? ` · Revision #${opt.revisionId}` : '（無啟用修訂）'}
                        </option>
                      ))}
                    </select>
                    <div className="ai-hint">
                      {dependencyId ? `將釘選 Connection 修訂 #${dependencyId}` : '不會以 Connection ID 取代修訂 ID。'}
                    </div>
                  </div>
        </section>
      )}
      {kind === 'strategy' && (
        <section className="ai-section">
          <div className="ai-section-title"><h3>Profile</h3><p>選取確切的 Profile 修訂；此參照獨立於設定文件。</p></div>
                <div className="ai-field full">
                  <label htmlFor="ai-strat-profile">Profile（依名稱選取）</label>
                  <select
                    id="ai-strat-profile"
                    className="ai-select"
                    disabled={readOnly}
                    value={dependencyId}
                    onChange={e => onDependencyIdChange(e.target.value)}
                  >
                    <option value="">請選擇 Profile 修訂</option>
                    {profileOptions.map(opt => (
                      <option
                        key={`${opt.resource.id}-${opt.revisionId ?? 'none'}`}
                        value={opt.revisionId !== null ? String(opt.revisionId) : ''}
                        disabled={opt.revisionId === null}
                      >
                        {opt.resource.name}
                        {opt.revisionId !== null ? ` · #${opt.revisionId}` : '（無啟用修訂）'}
                      </option>
                    ))}
                  </select>
                </div>
        </section>
      )}

      {draft.mode !== 'normal' ? (
        <section className="ai-section ai-panel-enter" key={`mode-${draft.mode}`}>
          <div className="ai-callout">
            <Icon name="help" />
            <div>
              同一份完整設定草稿的 <strong>{draft.mode.toUpperCase()}</strong> 表示（包含 General 與 Advanced）。名稱、相依修訂、Bindings 與憑證獨立管理；API Key 與私鑰不會出現在此處。
            </div>
          </div>
          {modeNotice && <div className="ai-callout warning" role="alert">{modeNotice}</div>}
          <label className="sr-only" htmlFor="ai-raw-editor">{draft.mode.toUpperCase()} 設定內容</label>
          <textarea
            id="ai-raw-editor"
            className="ai-textarea code"
            readOnly={readOnly}
            spellCheck={false}
            value={draft.rawText}
            onChange={e => onDraftChange(updateRawText(draft, e.target.value))}
          />
          <div className="ai-toolbar" style={{ marginTop: 12, marginBottom: 0 }}>
            <button
              type="button"
              className="button small-button"
              disabled={readOnly || draft.historyIndex <= 0}
              onClick={() => onDraftChange(undoDraft(draft))}
            >
              復原
            </button>
            <button
              type="button"
              className="button small-button"
              disabled={readOnly || draft.historyIndex >= draft.history.length - 1}
              onClick={() => onDraftChange(redoDraft(draft))}
            >
              重做
            </button>
            {!draft.parseValid && (
              <button
                type="button"
                className="button small-button"
                disabled={readOnly}
                onClick={() => { onModeNotice(null); onDraftChange(discardInvalidRawChanges(draft)); }}
              >
                捨棄無效的原始碼變更
              </button>
            )}
            <div className="ai-grow" />
            <button type="button" className="button small-button" onClick={() => setExported(exportDraft(draft, 'json'))}>
              匯出 JSON（已去敏）
            </button>
            <button type="button" className="button small-button" onClick={() => setExported(exportDraft(draft, 'yaml'))}>
              匯出 YAML（已去敏）
            </button>
          </div>
          {draft.diagnostics.length > 0 && (
            <div className="ai-callout error" role="alert" style={{ marginTop: 14, marginBottom: 0 }}>
              <Icon name="alert" />
              <div>
                <strong>驗證訊息（{draft.diagnostics.length}）</strong>
                <ul style={{ marginTop: 6, listStyle: 'disc', paddingLeft: 18 }}>
                  {draft.diagnostics.map((d, i) => (
                    <li key={`${d.code}-${d.path}-${i}`} className="small">
                      <code>{d.path}</code>
                      {d.line ? ` (L${d.line}:${d.column ?? 1})` : ''}: {d.message}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
          {exported && (
            <details open style={{ marginTop: 14 }}>
              <summary className="small muted" style={{ cursor: 'pointer' }}>匯出預覽（已移除憑證與 TLS 參照）</summary>
              <pre className="ai-diff-box" style={{ marginTop: 8 }}>{exported}</pre>
            </details>
          )}
        </section>
      ) : (
        <div className="ai-panel-enter" key="mode-normal">
          <div className="ai-toolbar" style={{ marginBottom: 14 }}>
            <button
              type="button"
              className="button small-button"
              disabled={readOnly || draft.historyIndex <= 0}
              onClick={() => onDraftChange(undoDraft(draft))}
            >
              復原
            </button>
            <button
              type="button"
              className="button small-button"
              disabled={readOnly || draft.historyIndex >= draft.history.length - 1}
              onClick={() => onDraftChange(redoDraft(draft))}
            >
              重做
            </button>
          </div>
          {kind === 'connection' && (
            <section className="ai-section" aria-labelledby="ai-conn-basic-heading">
              <div className="ai-section-title">
                <h3 id="ai-conn-basic-heading">基本設定</h3>
                <p>選擇服務類型並填寫 API 的基礎網址。</p>
              </div>
              <div className="ai-field-grid">
                <div className="ai-field">
                  <label htmlFor="ai-conn-provider">供應商類型</label>
                  <select
                    id="ai-conn-provider"
                    className="ai-select"
                    disabled={readOnly}
                    value={typeof canonical.provider === 'string' ? canonical.provider : ''}
                    onChange={e => setField('provider', e.target.value || undefined)}
                  >
                    <option value="">（未設定）</option>
                    {PROVIDER_OPTIONS.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
                  </select>
                </div>
                <div className="ai-field">
                  <label htmlFor="ai-conn-dialect">API 方言</label>
                  <select
                    id="ai-conn-dialect"
                    className="ai-select"
                    disabled={readOnly}
                    value={typeof canonical.dialect === 'string' ? canonical.dialect : ''}
                    onChange={e => setField('dialect', e.target.value || undefined)}
                  >
                    <option value="">（未設定）</option>
                    {DIALECT_OPTIONS.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
                  </select>
                </div>
                <div className="ai-field full">
                  <label htmlFor="ai-conn-endpoint">Endpoint URL（必填）</label>
                  <input
                    id="ai-conn-endpoint"
                    aria-required="true"
                    aria-invalid={Boolean(showEndpointIssue)}
                    aria-describedby="ai-endpoint-hint"
                    onBlur={() => setEndpointBlurred(true)}
                    className="ai-input"
                    type="url"
                    spellCheck={false}
                    readOnly={readOnly}
                    placeholder={canonical.dialect === 'ollama_native' ? 'http://127.0.0.1:11434（不加 /api 或 /v1）' : 'https://api.openai.com/v1'}
                    value={typeof canonical.endpoint === 'string' ? canonical.endpoint : ''}
                    onChange={e => setField('endpoint', e.target.value || undefined)}
                  />
                  <div id="ai-endpoint-hint" aria-live="polite" className={showEndpointIssue ? 'ai-field-error' : 'ai-hint'}>
                    {showEndpointIssue ? endpointMessage : canonical.dialect === 'ollama_native'
                      ? 'Ollama Native 請填寫伺服器基礎網址，系統自動呼叫 /api/chat 或 /api/embed。'
                      : '請填寫完整 HTTP(S) 基礎網址，例如 https://api.openai.com/v1。'}
                  </div>
                </div>
                <div className="ai-field">
                  <label htmlFor="ai-conn-auth">驗證方式</label>
                  <select
                    id="ai-conn-auth"
                    className="ai-select"
                    disabled={readOnly || isHttp}
                    value={isHttp ? 'none' : (typeof canonical.auth === 'string' ? canonical.auth : '')}
                    onChange={e => {
                      const nextAuth = e.target.value || undefined;
                      let next = updateCanonicalField(draft, 'auth', nextAuth);
                      if (nextAuth !== 'api_key_header' && 'auth_header_name' in next.canonical) {
                        next = updateCanonicalField(next, 'auth_header_name', undefined);
                      }
                      onDraftChange(next);
                    }}
                  >
                    <option value={isHttp ? 'none' : ''}>{isHttp ? '無驗證（HTTP）' : '（未設定）'}</option>
                    {!isHttp && AUTH_OPTIONS.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
                  </select>
                </div>
                {!isHttp && canonical.auth === 'api_key_header' && (
                  <div className="ai-field">
                    <label htmlFor="ai-conn-auth-header">API Key Header 名稱</label>
                    <input
                      id="ai-conn-auth-header"
                      className="ai-input"
                      type="text"
                      maxLength={64}
                      spellCheck={false}
                      readOnly={readOnly}
                      placeholder="例如 x-api-key"
                      value={typeof canonical.auth_header_name === 'string' ? canonical.auth_header_name : ''}
                      onChange={e => setField('auth_header_name', e.target.value || undefined)}
                    />
                    <div className="ai-hint">不可使用 Authorization、Host、Cookie、X-Forwarded-* 或 Sec-* 等受保留標頭。</div>
                  </div>
                )}
                <div className="ai-field">
                  <label htmlFor="ai-conn-protocol">傳輸協定</label>
                  <select
                    id="ai-conn-protocol"
                    className="ai-select"
                    disabled={readOnly}
                    value={typeof canonical.protocol === 'string' ? canonical.protocol : 'https-json'}
                    onChange={e => {
                      const nextProto = e.target.value;
                      let next = updateCanonicalField(draft, 'protocol', nextProto);
                      if (nextProto === 'http-json') {
                        next = updateCanonicalField(next, 'auth', 'none');
                        next = updateCanonicalField(next, 'auth_header_name', undefined);
                      } else if (next.canonical.auth === 'none') {
                        next = updateCanonicalField(next, 'auth', 'bearer');
                      }
                      onDraftChange(next);
                    }}
                  >
                    {PROTOCOL_OPTIONS.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
                  </select>
                </div>
              </div>
              {connectionDiagnostics.length > 0 && (
                <div className="ai-callout error" role="alert" style={{ marginTop: 16, marginBottom: 0 }}>
                  <Icon name="alert" />
                  <div>
                    <ul style={{ listStyle: 'disc', paddingLeft: 18 }}>
                      {connectionDiagnostics.map((d, i) => (
                        <li key={`${d.code}-${d.path}-${i}`} className="small">
                          <code>{d.path}</code>: {d.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </section>
          )}

          {kind === 'model' && (
            <>
              <section className="ai-section">
                <div className="ai-section-title">
                  <h3>模型識別與來源連線</h3>
                  <p>選擇提供此模型的 Connection（送出其確切授權修訂 ID），並填入上游 Model ID。</p>
                </div>
                <div className="ai-field-grid">
                  <div className="ai-field">
                    <label htmlFor="ai-model-code">上游 Model ID</label>
                    <input
                      id="ai-model-code"
                      className="ai-input"
                      type="text"
                      readOnly={readOnly}
                      placeholder="gpt-4o-mini"
                      value={typeof canonical.model_code === 'string' ? canonical.model_code : ''}
                      onChange={e => setField('model_code', e.target.value || undefined)}
                    />
                    <div className="ai-hint">上游 API 使用的模型識別碼，支援 OpenRouter :free 及 Ollama :tag 後綴。</div>
                  </div>
                </div>
              </section>

              <section className="ai-section">
                <div className="ai-section-title">
                  <h3>能力與限制</h3>
                  <p>依實際模型支援的能力設定；若勾選 embeddings 請填寫向量維度。</p>
                </div>
                <div className="ai-field-grid">
                  <fieldset className="ai-field full" style={{ border: 0, padding: 0, margin: 0 }}>
                    <legend>Capabilities</legend>
                    <div className="ai-checkrow">
                      {CAPABILITIES.map(cap => (
                        <label key={cap} className="ai-check-pill">
                          <input
                            type="checkbox"
                            disabled={readOnly}
                            checked={selectedCapabilities.includes(cap)}
                            onChange={() => toggleListItem('capabilities', cap)}
                          />
                          {cap}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <fieldset className="ai-field full" style={{ border: 0, padding: 0, margin: 0 }}>
                    <legend>Modalities</legend>
                    <div className="ai-checkrow">
                      {MODALITIES.map(mod => (
                        <label key={mod} className="ai-check-pill">
                          <input
                            type="checkbox"
                            disabled={readOnly}
                            checked={selectedModalities.includes(mod)}
                            onChange={() => toggleListItem('modalities', mod)}
                          />
                          {mod}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <div className="ai-field">
                    <label htmlFor="ai-model-ctx">Context window</label>
                    <input
                      id="ai-model-ctx"
                      className="ai-input"
                      type="number"
                      min={1}
                      max={1048576}
                      readOnly={readOnly}
                      value={typeof canonical.context_window === 'number' ? String(canonical.context_window) : ''}
                      onChange={e => setField('context_window', e.target.value ? Number(e.target.value) : undefined)}
                    />
                    <div className="ai-hint">tokens</div>
                  </div>
                  <div className="ai-field">
                    <label htmlFor="ai-model-max-out">Max output tokens</label>
                    <input
                      id="ai-model-max-out"
                      className="ai-input"
                      type="number"
                      min={1}
                      max={1048576}
                      readOnly={readOnly}
                      value={typeof canonical.max_output_tokens === 'number' ? String(canonical.max_output_tokens) : ''}
                      onChange={e => setField('max_output_tokens', e.target.value ? Number(e.target.value) : undefined)}
                    />
                    <div className="ai-hint">tokens</div>
                  </div>
                  {selectedCapabilities.includes('embeddings') && (
                    <div className="ai-field full">
                      <label htmlFor="ai-model-dims">Embedding dimensions</label>
                      <input
                        id="ai-model-dims"
                        className="ai-input"
                        type="number"
                        min={1}
                        max={65536}
                        readOnly={readOnly}
                        value={typeof canonical.embedding_dimensions === 'number' ? String(canonical.embedding_dimensions) : ''}
                        onChange={e => setField('embedding_dimensions', e.target.value ? Number(e.target.value) : undefined)}
                      />
                      <div className="ai-hint">向量維度必須與實際模型輸出一致。</div>
                    </div>
                  )}
                </div>
                {draft.diagnostics.length > 0 && (
                  <div className="ai-callout error" role="alert" style={{ marginTop: 16, marginBottom: 0 }}>
                    <Icon name="alert" />
                    <ul style={{ listStyle: 'disc', paddingLeft: 18 }}>
                      {draft.diagnostics.map((d, i) => (
                        <li key={`${d.code}-${d.path}-${i}`} className="small"><code>{d.path}</code>: {d.message}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            </>
          )}

          {kind === 'profile' && (() => {
            const rawContract = typeof canonical.workflow_contract === 'string' ? canonical.workflow_contract : '';
            const contractKnown = rawContract === '' || rawContract === 'analysis' || rawContract === 'search';
            const versionDiag = draft.diagnostics.find(d => d.path === '/workflow_version');
            const contractDiag = draft.diagnostics.find(d => d.path === '/workflow_contract');
            const otherProfileDiags = draft.diagnostics.filter(d => d.path !== '/workflow_version' && d.path !== '/workflow_contract');
            return (
              <section className="ai-section">
                <div className="ai-section-title">
                  <h3>工作流程</h3>
                  <p>Profile 定義各任務角色所釘選的模型修訂與預設行為。</p>
                </div>
                {rawContract === 'vision_analysis' && (
                  <div className="ai-callout warning" role="alert">
                    <Icon name="alert" />
                    <div className="ai-grow">
                      <strong>偵測到舊格式工作流程契約（vision_analysis）</strong>
                      <p className="small" style={{ marginTop: 4 }}>
                        Core 目前僅接受 <code>analysis</code> 或 <code>search</code>。為避免默默覆寫既有設定，系統保留原值供您檢視；確認後可預覽並轉換為 <code>analysis</code>（v1）。
                      </p>
                      {!readOnly && (
                        <div className="ai-row-actions" style={{ justifyContent: 'flex-start', marginTop: 8 }}>
                          <button
                            type="button"
                            className="button small-button primary"
                            onClick={() => {
                              let next = updateCanonicalField(draft, 'workflow_contract', 'analysis');
                              next = updateCanonicalField(next, 'workflow_version', 1);
                              onDraftChange(next);
                            }}
                          >
                            預覽並轉換為 analysis (v1)
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
                <div className="ai-field-grid">
                  <div className="ai-field">
                    <label htmlFor="ai-profile-contract">Workflow contract</label>
                    <select
                      id="ai-profile-contract"
                      className="ai-select"
                      disabled={readOnly}
                      aria-invalid={Boolean(contractDiag)}
                      aria-describedby="ai-profile-contract-hint"
                      value={rawContract}
                      onChange={e => {
                        const nextContract = e.target.value || undefined;
                        let next = updateCanonicalField(draft, 'workflow_contract', nextContract);
                        if (!nextContract && 'workflow_version' in next.canonical) {
                          next = updateCanonicalField(next, 'workflow_version', undefined);
                        }
                        if (nextContract !== 'search' && 'search_config' in next.canonical) {
                          next = updateCanonicalField(next, 'search_config', undefined);
                        }
                        onDraftChange(next);
                      }}
                    >
                      <option value="analysis">analysis（圖片分析）</option>
                      <option value="search">search（搜尋與重排）</option>
                      {rawContract === '' && <option value="">（未指定 · 舊格式相容）</option>}
                      {!contractKnown && (
                        <option value={rawContract}>{rawContract}（不支援的舊值）</option>
                      )}
                    </select>
                    <div id="ai-profile-contract-hint" className={contractDiag ? 'ai-field-error' : 'ai-hint'}>
                      {contractDiag ? contractDiag.message : '僅支援圖片分析（analysis）或搜尋與重排（search）。'}
                    </div>
                  </div>
                  <div className="ai-field">
                    <label htmlFor="ai-profile-version">Workflow version</label>
                    <input
                      id="ai-profile-version"
                      className="ai-input"
                      type="number"
                      min={1}
                      max={1}
                      step={1}
                      readOnly={readOnly}
                      aria-invalid={Boolean(versionDiag)}
                      aria-describedby="ai-profile-version-hint"
                      value={canonical.workflow_version !== undefined ? String(canonical.workflow_version) : ''}
                      onChange={e => {
                        const raw = e.target.value.trim();
                        if (raw === '') {
                          setField('workflow_version', undefined);
                          return;
                        }
                        const n = Number(raw);
                        setField('workflow_version', Number.isFinite(n) ? n : raw);
                      }}
                    />
                    <div id="ai-profile-version-hint" className={versionDiag ? 'ai-field-error' : 'ai-hint'} role={versionDiag ? 'alert' : undefined}>
                      {versionDiag ? versionDiag.message : '目前工作流程契約僅支援版本 1；未指定 workflow_contract 時請留空。'}
                    </div>
                  </div>
                </div>
                {otherProfileDiags.length > 0 && (
                  <div className="ai-callout error" role="alert" style={{ marginTop: 16, marginBottom: 0 }}>
                    <Icon name="alert" />
                    <ul style={{ listStyle: 'disc', paddingLeft: 18 }}>
                      {otherProfileDiags.map((d, i) => (
                        <li key={`${d.code}-${d.path}-${i}`} className="small"><code>{d.path}</code>: {d.message}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            );
          })()}

          {kind === 'strategy' && (
            <section className="ai-section">
              <div className="ai-section-title">
                <h3>相容性策略設定</h3>
                <p>指向既有 Profile 修訂，供需要 Strategy 相容路徑的執行流程使用。</p>
              </div>
              <div className="ai-field-grid">
                <div className="ai-field">
                  <label htmlFor="ai-strat-timeout">Timeout（秒）</label>
                  <input
                    id="ai-strat-timeout"
                    className="ai-input"
                    type="number"
                    min={1}
                    max={120}
                    readOnly={readOnly}
                    value={typeof canonical.timeout_seconds === 'number' ? String(canonical.timeout_seconds) : '30'}
                    onChange={e => setField('timeout_seconds', e.target.value ? Number(e.target.value) : undefined)}
                  />
                </div>
                <div className="ai-field">
                  <label htmlFor="ai-strat-selection">選取策略</label>
                  <select
                    id="ai-strat-selection"
                    className="ai-select"
                    disabled={readOnly}
                    value={typeof canonical.selection === 'string' ? canonical.selection : 'ordered'}
                    onChange={e => setField('selection', e.target.value)}
                  >
                    <option value="ordered">ordered</option>
                    <option value="primary_only">primary_only</option>
                  </select>
                </div>
              </div>
              {draft.diagnostics.length > 0 && (
                <div className="ai-callout error" role="alert" style={{ marginTop: 16, marginBottom: 0 }}>
                  <Icon name="alert" />
                  <ul style={{ listStyle: 'disc', paddingLeft: 18 }}>
                    {draft.diagnostics.map((d, i) => (
                      <li key={`${d.code}-${d.path}-${i}`} className="small"><code>{d.path}</code>: {d.message}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* Bindings remain editable in every code/form representation. */}
      {kind === 'profile' && (() => {
        const allowedRoles = bindingRolesForContract(canonical.workflow_contract);
        const defaultRole = defaultBindingRoleForContract(canonical.workflow_contract);
        const nextPriorityFor = (role: string) => {
          const used = new Set(bindings.filter(x => x.role === role).map(x => x.priority));
          let p = 0;
          while (used.has(p) && p < 1000) p++;
          return p;
        };
        return (
              <section className="ai-section">
                <div className="ai-section-title">
                  <h3>Model bindings</h3>
                  <p>可加入多筆模型綁定；每筆會保留角色、優先順序、必要旗標與覆寫參數。同角色不可重複優先順序或重複模型修訂，且至少須有一筆必要任務。</p>
                </div>
                {bindings.length === 0 ? (
                  <p className="small muted" style={{ padding: '12px 0' }}>尚未加入任何模型綁定。</p>
                ) : (
                  bindings.map((b, idx) => (
                    <div key={idx} className="ai-binding-card">
                      <div className="ai-binding-head">
                        <strong className="small">Binding {idx + 1}</strong>
                        <button
                          type="button"
                          className="button small-button ai-btn-danger"
                          disabled={readOnly}
                          onClick={() => onBindingsChange(bindings.filter((_, i) => i !== idx))}
                        >
                          移除
                        </button>
                      </div>
                      <div className="ai-field-grid">
                        <div className="ai-field">
                          <label htmlFor={`ai-bind-role-${idx}`}>角色</label>
                          <select
                            id={`ai-bind-role-${idx}`}
                            className="ai-select"
                            disabled={readOnly}
                            value={b.role}
                            onChange={e => onBindingsChange(bindings.map((x, i) => i === idx ? { ...x, role: e.target.value } : x))}
                          >
                            {allowedRoles.map(r => <option key={r} value={r}>{r}</option>)}
                            {!allowedRoles.includes(b.role) && (
                              <option value={b.role}>{b.role}（與目前契約不相容）</option>
                            )}
                          </select>
                        </div>
                        <div className="ai-field">
                          <label htmlFor={`ai-bind-model-${idx}`}>模型（釘選修訂）</label>
                          <select
                            id={`ai-bind-model-${idx}`}
                            className="ai-select"
                            disabled={readOnly}
                            value={b.model_revision_id}
                            onChange={e => onBindingsChange(bindings.map((x, i) => i === idx ? { ...x, model_revision_id: e.target.value } : x))}
                          >
                            <option value="">請選擇 Model 修訂</option>
                            {modelOptions.map(opt => (
                              <option
                                key={`${opt.resource.id}-${opt.revisionId ?? 'none'}`}
                                value={opt.revisionId !== null ? String(opt.revisionId) : ''}
                                disabled={opt.revisionId === null}
                              >
                                {opt.resource.name}
                                {opt.revisionId !== null ? ` · #${opt.revisionId}` : '（無啟用修訂）'}
                              </option>
                            ))}
                            {b.model_revision_id && !modelOptions.some(o => String(o.revisionId) === b.model_revision_id) && (
                              <option value={b.model_revision_id}>既有修訂 #{b.model_revision_id}</option>
                            )}
                          </select>
                        </div>
                        <div className="ai-field">
                          <label htmlFor={`ai-bind-prio-${idx}`}>優先順序</label>
                          <input
                            id={`ai-bind-prio-${idx}`}
                            className="ai-input"
                            type="number"
                            min={0}
                            max={1000}
                            readOnly={readOnly}
                            value={String(b.priority)}
                            onChange={e => onBindingsChange(bindings.map((x, i) => i === idx ? { ...x, priority: Math.max(0, Number(e.target.value) || 0) } : x))}
                          />
                        </div>
                        <div className="ai-field" style={{ justifyContent: 'center' }}>
                          <label className="ai-switch">
                            <input
                              type="checkbox"
                              disabled={readOnly}
                              checked={b.required}
                              onChange={e => onBindingsChange(bindings.map((x, i) => i === idx ? { ...x, required: e.target.checked } : x))}
                            />
                            必要任務（required）
                          </label>
                        </div>
                      </div>
                      <details style={{ marginTop: 12 }}>
                        <summary className="small muted" style={{ cursor: 'pointer' }}>參數覆寫（overrides）</summary>
                        <div className="ai-field-grid" style={{ marginTop: 10 }}>
                          <div className="ai-field">
                            <label htmlFor={`ai-bind-temp-${idx}`}>Temperature</label>
                            <input
                              id={`ai-bind-temp-${idx}`}
                              className="ai-input"
                              type="number"
                              min={0}
                              max={2}
                              step="any"
                              readOnly={readOnly}
                              value={b.overrides.temperature !== undefined ? String(b.overrides.temperature) : ''}
                              onChange={e => {
                                const val = e.target.value === '' ? undefined : Number(e.target.value);
                                onBindingsChange(bindings.map((x, i) => {
                                  if (i !== idx) return x;
                                  const next = { ...x.overrides };
                                  if (val === undefined) delete next.temperature;
                                  else next.temperature = val;
                                  return { ...x, overrides: next };
                                }));
                              }}
                            />
                          </div>
                          <div className="ai-field">
                            <label htmlFor={`ai-bind-topp-${idx}`}>Top P</label>
                            <input
                              id={`ai-bind-topp-${idx}`}
                              className="ai-input"
                              type="number"
                              min={0.01}
                              max={1}
                              step="any"
                              readOnly={readOnly}
                              value={b.overrides.top_p !== undefined ? String(b.overrides.top_p) : ''}
                              onChange={e => {
                                const val = e.target.value === '' ? undefined : Number(e.target.value);
                                onBindingsChange(bindings.map((x, i) => {
                                  if (i !== idx) return x;
                                  const next = { ...x.overrides };
                                  if (val === undefined) delete next.top_p;
                                  else next.top_p = val;
                                  return { ...x, overrides: next };
                                }));
                              }}
                            />
                          </div>
                          <div className="ai-field">
                            <label htmlFor={`ai-bind-maxtok-${idx}`}>Max output tokens</label>
                            <input
                              id={`ai-bind-maxtok-${idx}`}
                              className="ai-input"
                              type="number"
                              min={1}
                              max={1048576}
                              readOnly={readOnly}
                              value={b.overrides.max_output_tokens !== undefined ? String(b.overrides.max_output_tokens) : ''}
                              onChange={e => {
                                const val = e.target.value === '' ? undefined : Number(e.target.value);
                                onBindingsChange(bindings.map((x, i) => {
                                  if (i !== idx) return x;
                                  const next = { ...x.overrides };
                                  if (val === undefined) delete next.max_output_tokens;
                                  else next.max_output_tokens = val;
                                  return { ...x, overrides: next };
                                }));
                              }}
                            />
                          </div>
                        </div>
                      </details>
                    </div>
                  ))
                )}
                {bindingErrors.length > 0 && bindings.length > 0 && (
                  <div className="ai-callout error" role="alert" style={{ marginBottom: 12 }}>
                    <Icon name="alert" />
                    <ul style={{ listStyle: 'disc', paddingLeft: 18 }}>
                      {bindingErrors.map((err, i) => (
                        <li key={i} className="small">{err}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <button
                  type="button"
                  className="button small-button"
                  disabled={readOnly}
                  onClick={() => onBindingsChange([
                    ...bindings,
                    { role: defaultRole, model_revision_id: '', priority: nextPriorityFor(defaultRole), required: true, overrides: {} },
                  ])}
                >
                  <Icon name="plus" />
                  新增 Model binding
                </button>
              </section>
        );
      })()}

      {/* Credential & TLS section ALWAYS remains visible on General for Connection, even in JSON/YAML mode */}
      {children}

      {/* Keep mode control accessible helper export */}
      <span hidden data-mode-control-bound={handleMode.name} />
    </>
  );
}

export function ModeSegmentedControl({
  mode,
  onSelect,
}: {
  mode: EditorMode;
  onSelect: (next: EditorMode) => void;
}) {
  return (
    <div className="ai-mode" role="group" aria-label="設定編輯模式">
      {(['normal', 'json', 'yaml'] as const).map(m => (
        <button
          key={m}
          type="button"
          aria-pressed={mode === m}
          onClick={() => onSelect(m)}
        >
          {m === 'normal' ? 'Normal' : m.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
