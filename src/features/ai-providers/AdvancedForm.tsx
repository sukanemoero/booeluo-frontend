import { updateCanonicalField, type ConfigDraftState } from '../../shared/config-editor/state.ts';
import type { CoreResourceKind } from '../core-registry/index.ts';
import { CAPABILITIES } from './types.ts';

export function AdvancedForm({
  kind,
  draft,
  onDraftChange,
  readOnly = false,
}: {
  kind: CoreResourceKind;
  draft: ConfigDraftState;
  onDraftChange: (next: ConfigDraftState) => void;
  readOnly?: boolean;
}) {
  const c = draft.canonical;
  const setField = (key: string, value: unknown) => onDraftChange(updateCanonicalField(draft, key, value));
  const selectedCapabilities = Array.isArray(c.capabilities) ? (c.capabilities as string[]) : [];

  if (kind === 'connection') {
    return (
      <div className="ai-panel-enter">
        <section className="ai-section">
          <div className="ai-section-title">
            <h3>逾時與請求大小</h3>
            <p>控制連線建立、讀取逾時與單筆請求上限。</p>
          </div>
          <div className="ai-field-grid">
            <div className="ai-field">
              <label htmlFor="ai-adv-conn-timeout">連線逾時（秒）</label>
              <input
                id="ai-adv-conn-timeout"
                className="ai-input"
                type="number"
                min={1}
                max={30}
                readOnly={readOnly}
                value={typeof c.connect_timeout_seconds === 'number' ? String(c.connect_timeout_seconds) : ''}
                onChange={e => setField('connect_timeout_seconds', e.target.value ? Number(e.target.value) : undefined)}
              />
              <div className="ai-hint">範圍：1–30 秒</div>
            </div>
            <div className="ai-field">
              <label htmlFor="ai-adv-read-timeout">讀取逾時（秒）</label>
              <input
                id="ai-adv-read-timeout"
                className="ai-input"
                type="number"
                min={1}
                max={120}
                readOnly={readOnly}
                value={typeof c.read_timeout_seconds === 'number' ? String(c.read_timeout_seconds) : ''}
                onChange={e => setField('read_timeout_seconds', e.target.value ? Number(e.target.value) : undefined)}
              />
              <div className="ai-hint">範圍：1–120 秒</div>
            </div>
            <div className="ai-field">
              <label htmlFor="ai-adv-max-bytes">最大請求大小（bytes）</label>
              <input
                id="ai-adv-max-bytes"
                className="ai-input"
                type="number"
                min={1024}
                max={16777216}
                readOnly={readOnly}
                value={typeof c.max_request_bytes === 'number' ? String(c.max_request_bytes) : ''}
                onChange={e => setField('max_request_bytes', e.target.value ? Number(e.target.value) : undefined)}
              />
            </div>
            <div className="ai-field">
              <label htmlFor="ai-adv-endpoint-policy">端點政策</label>
              <select
                id="ai-adv-endpoint-policy"
                className="ai-select"
                disabled={readOnly}
                value={typeof c.endpoint_policy === 'string' ? c.endpoint_policy : ''}
                onChange={e => setField('endpoint_policy', e.target.value || undefined)}
              >
                <option value="">（部署預設）</option>
                <option value="public">public</option>
                <option value="private_approved">private_approved</option>
              </select>
            </div>
          </div>
        </section>

        <section className="ai-section">
          <div className="ai-section-title">
            <h3>流量與預算</h3>
            <p>資源層級建議值；實際強制上限以部署政策為準。</p>
          </div>
          <div className="ai-field-grid">
            <div className="ai-field">
              <label htmlFor="ai-adv-rpm">Requests per minute（RPM）</label>
              <input
                id="ai-adv-rpm"
                className="ai-input"
                type="number"
                min={1}
                max={100000}
                readOnly={readOnly}
                value={typeof c.rate_limit_rpm === 'number' ? String(c.rate_limit_rpm) : ''}
                onChange={e => setField('rate_limit_rpm', e.target.value ? Number(e.target.value) : undefined)}
              />
            </div>
            <div className="ai-field">
              <label htmlFor="ai-adv-concurrency">最大併發數</label>
              <input
                id="ai-adv-concurrency"
                className="ai-input"
                type="number"
                min={1}
                max={256}
                readOnly={readOnly}
                value={typeof c.max_concurrency === 'number' ? String(c.max_concurrency) : ''}
                onChange={e => setField('max_concurrency', e.target.value ? Number(e.target.value) : undefined)}
              />
            </div>
            <div className="ai-field">
              <label htmlFor="ai-adv-budget">每日預算（USD）</label>
              <input
                id="ai-adv-budget"
                className="ai-input"
                type="number"
                min={0}
                max={1000000}
                step="any"
                readOnly={readOnly}
                value={typeof c.budget_usd_daily === 'number' ? String(c.budget_usd_daily) : ''}
                onChange={e => setField('budget_usd_daily', e.target.value === '' ? undefined : Number(e.target.value))}
              />
            </div>
          </div>
        </section>

        <section className="ai-section">
          <div className="ai-section-title">
            <h3>支援能力與隱私</h3>
            <p>限制可綁定至本 Connection 的 Model 能力。</p>
          </div>
          <div className="ai-checkrow" style={{ marginBottom: 16 }}>
            {CAPABILITIES.map(cap => (
              <label key={cap} className="ai-check-pill">
                <input
                  type="checkbox"
                  disabled={readOnly}
                  checked={selectedCapabilities.includes(cap)}
                  onChange={() => {
                    const next = selectedCapabilities.includes(cap)
                      ? selectedCapabilities.filter(x => x !== cap)
                      : [...new Set([...selectedCapabilities, cap])];
                    setField('capabilities', next.length > 0 ? next : undefined);
                  }}
                />
                {cap}
              </label>
            ))}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <label className="ai-switch">
              <input
                type="checkbox"
                disabled={readOnly}
                checked={c.zero_data_retention === true}
                onChange={e => setField('zero_data_retention', e.target.checked)}
              />
              Zero Data Retention（依供應商支援情況）
            </label>
            <label className="ai-switch">
              <input
                type="checkbox"
                disabled={readOnly}
                checked={c.enabled !== false}
                onChange={e => setField('enabled', e.target.checked)}
              />
              啟用此 Connection
            </label>
          </div>
        </section>

        <section className="ai-section">
          <div className="ai-section-title">
            <h3>憑證診斷資訊（唯讀）</h3>
            <p>由 Core 配發的不可變參照，無法於設定表單中手動更改。</p>
          </div>
          <div className="ai-field-grid">
            <div className="ai-field">
              <label htmlFor="ai-adv-cred-ref">Credential reference</label>
              <input
                id="ai-adv-cred-ref"
                className="ai-input"
                type="text"
                readOnly
                value={typeof c.credential_ref === 'string' ? c.credential_ref : '（建立草稿後由 Core 配發）'}
              />
            </div>
            <div className="ai-field">
              <label htmlFor="ai-adv-cred-ver">Pinned credential version</label>
              <input
                id="ai-adv-cred-ver"
                className="ai-input"
                type="text"
                readOnly
                value={typeof c.credential_version === 'number' ? `v${c.credential_version}` : '（未釘選）'}
              />
            </div>
          </div>
        </section>
      </div>
    );
  }

  if (kind === 'model') {
    return (
      <div className="ai-panel-enter">
        <section className="ai-section">
          <div className="ai-section-title">
            <h3>模型進階中繼資料</h3>
            <p>可選的契約與版本識別資訊。</p>
          </div>
          <div className="ai-field-grid">
            <div className="ai-field">
              <label htmlFor="ai-adv-model-uprev">Upstream revision</label>
              <input
                id="ai-adv-model-uprev"
                className="ai-input"
                type="text"
                readOnly={readOnly}
                value={typeof c.upstream_revision === 'string' ? c.upstream_revision : ''}
                onChange={e => setField('upstream_revision', e.target.value || undefined)}
              />
            </div>
            <div className="ai-field">
              <label htmlFor="ai-adv-model-vspace">Vector space ID</label>
              <input
                id="ai-adv-model-vspace"
                className="ai-input"
                type="text"
                readOnly={readOnly}
                value={typeof c.vector_space_id === 'string' ? c.vector_space_id : ''}
                onChange={e => setField('vector_space_id', e.target.value || undefined)}
              />
            </div>
            <div className="ai-field">
              <label htmlFor="ai-adv-model-pre">Preprocessing version</label>
              <input
                id="ai-adv-model-pre"
                className="ai-input"
                type="text"
                readOnly={readOnly}
                value={typeof c.preprocessing_version === 'string' ? c.preprocessing_version : ''}
                onChange={e => setField('preprocessing_version', e.target.value || undefined)}
              />
            </div>
            <div className="ai-field">
              <label htmlFor="ai-adv-model-rating">Content rating contract</label>
              <input
                id="ai-adv-model-rating"
                className="ai-input"
                type="text"
                readOnly={readOnly}
                value={typeof c.content_rating_contract === 'string' ? c.content_rating_contract : ''}
                onChange={e => setField('content_rating_contract', e.target.value || undefined)}
              />
            </div>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="ai-panel-enter">
      <section className="ai-section">
        <div className="ai-section-title">
          <h3>進階參數</h3>
          <p>更多結構化欄位可於 General 切換至 JSON / YAML 模式檢視與編輯。</p>
        </div>
        <div className="ai-field-grid">
          {kind === 'strategy' && (
            <>
              <div className="ai-field">
                <label htmlFor="ai-adv-strat-attempts">最大重試次數</label>
                <input
                  id="ai-adv-strat-attempts"
                  className="ai-input"
                  type="number"
                  min={1}
                  max={5}
                  readOnly={readOnly}
                  value={typeof c.max_attempts === 'number' ? String(c.max_attempts) : '1'}
                  onChange={e => setField('max_attempts', e.target.value ? Number(e.target.value) : undefined)}
                />
              </div>
              <div className="ai-field">
                <label htmlFor="ai-adv-strat-backoff">重試退避（ms）</label>
                <input
                  id="ai-adv-strat-backoff"
                  className="ai-input"
                  type="number"
                  min={0}
                  max={60000}
                  readOnly={readOnly}
                  value={typeof c.retry_backoff_ms === 'number' ? String(c.retry_backoff_ms) : ''}
                  onChange={e => setField('retry_backoff_ms', e.target.value === '' ? undefined : Number(e.target.value))}
                />
              </div>
              <div className="ai-field">
                <label htmlFor="ai-adv-strat-conc">最大併發數</label>
                <input
                  id="ai-adv-strat-conc"
                  className="ai-input"
                  type="number"
                  min={1}
                  max={16}
                  readOnly={readOnly}
                  value={typeof c.max_concurrency === 'number' ? String(c.max_concurrency) : ''}
                  onChange={e => setField('max_concurrency', e.target.value ? Number(e.target.value) : undefined)}
                />
              </div>
              <div className="ai-field">
                <label htmlFor="ai-adv-strat-budget">Token 預算</label>
                <input
                  id="ai-adv-strat-budget"
                  className="ai-input"
                  type="number"
                  min={1}
                  max={1048576}
                  readOnly={readOnly}
                  value={typeof c.budget_tokens === 'number' ? String(c.budget_tokens) : ''}
                  onChange={e => setField('budget_tokens', e.target.value ? Number(e.target.value) : undefined)}
                />
              </div>
            </>
          )}
          {kind === 'profile' && (
            <div className="ai-field">
              <label htmlFor="ai-adv-prof-schema">Schema 版本</label>
              <input
                id="ai-adv-prof-schema"
                className="ai-input"
                type="number"
                readOnly
                value={typeof c.schema_version === 'number' ? String(c.schema_version) : '1'}
              />
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
