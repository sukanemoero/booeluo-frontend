import { useState } from 'react';
import { Icon } from '../../shared/ui/Icon.tsx';
import type { CredentialMetadata } from '../../infrastructure/http/credentials.ts';
import {
  deriveTlsSummary,
  emptySecretIntent,
  hasSecretIntent,
  type ClassifiedProviderError,
  type CredentialMetaState,
  type SecretIntent,
} from './types.ts';

const MAX_PEM_BYTES = 64 * 1024;

export function ConnectionCredentialsSection({
  isNew,
  settings,
  secretIntent,
  onSecretIntentChange,
  metadata,
  metadataState,
  metadataError = null,
  onRefreshMetadata,
  secretClearedNotice = false,
  stepUpHref,
  onRevokeVersion,
  revokeBusy = false,
  canEdit = true,
  canRevoke = false,
}: {
  isNew: boolean;
  settings: Record<string, unknown>;
  secretIntent: SecretIntent;
  onSecretIntentChange: (next: SecretIntent) => void;
  metadata: CredentialMetadata | null;
  metadataState: CredentialMetaState;
  metadataError?: ClassifiedProviderError | null;
  onRefreshMetadata?: (() => void) | undefined;
  secretClearedNotice?: boolean;
  stepUpHref?: string | undefined;
  onRevokeVersion?: ((version: number) => void) | undefined;
  revokeBusy?: boolean;
  canEdit?: boolean;
  canRevoke?: boolean;
}) {
  const [fileError, setFileError] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<number | null>(null);
  const isHttp = settings.protocol === 'http-json';
  const pinnedVersion = typeof settings.credential_version === 'number' ? settings.credential_version : null;
  const currentVersion = metadata?.currentVersion && metadata.currentVersion > 0 ? metadata.currentVersion : null;
  const hasExisting = !isNew && (currentVersion !== null || pinnedVersion !== null);
  const dirtySecret = hasSecretIntent(secretIntent);
  const hasCert = Boolean(secretIntent.clientCertPem.trim());
  const hasKey = Boolean(secretIntent.clientKeyPem.trim());
  const partialMtls = hasCert !== hasKey;

  const handleReadPem = async (
    file: File | undefined,
    field: 'ca' | 'cert' | 'key',
  ) => {
    setFileError(null);
    if (!file) {
      if (field === 'ca') onSecretIntentChange({ ...secretIntent, caPem: '', caName: '' });
      if (field === 'cert') onSecretIntentChange({ ...secretIntent, clientCertPem: '', clientCertName: '' });
      if (field === 'key') onSecretIntentChange({ ...secretIntent, clientKeyPem: '', clientKeyName: '' });
      return;
    }
    if (file.size > MAX_PEM_BYTES) {
      setFileError(`檔案「${file.name}」超過 64 KiB 上限，已略過讀取。`);
      return;
    }
    const text = await file.text();
    const safeName = file.name.replace(/[\u0000-\u001f\u007f/\\]/g, '_').slice(0, 80);
    if (field === 'ca') onSecretIntentChange({ ...secretIntent, caPem: text, caName: safeName });
    if (field === 'cert') onSecretIntentChange({ ...secretIntent, clientCertPem: text, clientCertName: safeName });
    if (field === 'key') onSecretIntentChange({ ...secretIntent, clientKeyPem: text, clientKeyName: safeName });
  };

  const statusText = (() => {
    if (isHttp) return 'HTTP 模式不使用憑證或 TLS。';
    if (metadataState === 'loading') return '正在查詢憑證版本資訊…';
    if (metadataState === 'policy_denied') {
      return '憑證服務拒絕查詢此連線的憑證版本（OpenBao 政策限制，非帳號登入異常）。請管理員檢查此連線路徑的憑證讀取政策。';
    }
    if (metadataState === 'step_up_required') {
      return '查詢憑證版本需要完成較高安全等級的二次驗證（aal2）。';
    }
    if (metadataState === 'denied') {
      return metadataError?.message ?? '目前帳號缺少管理此連線憑證的權限，無法查詢憑證版本。';
    }
    if (metadataState === 'unavailable') return '憑證服務目前無法連線，暫時無法確認現有版本。';
    if (metadataState === 'unknown') return '暫時無法確認現有憑證狀態，請稍後重新查證。';
    if (metadataState === 'missing') {
      if (pinnedVersion !== null) {
        return `目前修訂釘選 v${pinnedVersion}，但憑證服務查無對應版本（可能尚未上傳或已撤銷）。`;
      }
      return '尚未設定任何憑證版本。儲存時會透過寫入專用通道送至 OpenBao。';
    }
    if (currentVersion !== null) {
      return `已取得憑證版本 · 最新 v${currentVersion}${pinnedVersion !== null ? `（目前修訂釘選 v${pinnedVersion}）` : '（目前修訂尚未固定版本）'}。系統不會回傳既有明文。`;
    }
    if (pinnedVersion !== null) {
      return `目前修訂釘選 v${pinnedVersion}。系統不會回傳既有明文。`;
    }
    return '尚未設定憑證。儲存時會透過寫入專用通道送至 OpenBao。';
  })();

  const tlsSummary = deriveTlsSummary(settings);
  const openTlsByDefault = Boolean(secretIntent.caName || secretIntent.clientCertName || secretIntent.clientKeyName);

  return (
    <section className="ai-section" aria-labelledby="ai-cred-heading">
      <div className="ai-section-title">
        <h3 id="ai-cred-heading">驗證與安全傳輸</h3>
        <p>在此填寫 API Key 與選用的 TLS / mTLS 憑證；此區塊不會進入 JSON / YAML 或匯出檔案。</p>
      </div>

      {isHttp && (
        <div className="ai-callout warning">
          <Icon name="alert" />
          <div>
            HTTP 連線僅限政策允許的本機端點，<strong>不可</strong>附帶 API Key 或 TLS / mTLS 憑證。
          </div>
        </div>
      )}

      {secretClearedNotice && (
        <div className="ai-callout" role="status">
          <Icon name="shield" />
          <div>基於安全原則，先前的機密輸入欄位已自動清除；待問題排除後請重新輸入再試。</div>
        </div>
      )}

      <div className="ai-field">
        <label htmlFor="ai-cred-api-key">
          API Key{' '}
          <span className="muted" style={{ fontWeight: 400 }}>
            {hasExisting ? '（留空以保留現有憑證）' : '（依驗證方式填寫，write-only）'}
          </span>
        </label>
        <input
          id="ai-cred-api-key"
          className="ai-input"
          type="password"
          autoComplete="new-password"
          spellCheck={false}
          disabled={!canEdit || isHttp}
          value={secretIntent.apiKey}
          placeholder={hasExisting ? '已設定 · 輸入新值以整組替換' : '輸入 API Key'}
          onChange={e => onSecretIntentChange({ ...secretIntent, apiKey: e.target.value })}
        />
        <div className="ai-hint" role={metadataState === 'policy_denied' || metadataState === 'denied' ? 'status' : undefined}>
          {statusText}
        </div>
        {!isNew && !isHttp && (onRefreshMetadata || (metadataState === 'step_up_required' && stepUpHref) || dirtySecret) && (
          <div className="ai-row-actions" style={{ justifyContent: 'flex-start', marginTop: 6 }}>
            {onRefreshMetadata && (
              <button
                type="button"
                className="button small-button"
                disabled={metadataState === 'loading'}
                onClick={onRefreshMetadata}
              >
                {metadataState === 'loading' ? '查詢中…' : '重新檢查憑證狀態'}
              </button>
            )}
            {metadataState === 'step_up_required' && stepUpHref && (
              <a className="button small-button primary" href={stepUpHref}>重新驗證身分</a>
            )}
            {dirtySecret && (
              <button
                type="button"
                className="button small-button"
                onClick={() => onSecretIntentChange(emptySecretIntent())}
              >
                清除已輸入機密
              </button>
            )}
          </div>
        )}
        {metadataError && (metadataError.backendCode || metadataError.requestId) && (
          <details style={{ marginTop: 6 }}>
            <summary className="small muted" style={{ cursor: 'pointer' }}>憑證查詢診斷資訊</summary>
            <div className="small muted" style={{ marginTop: 4 }}>
              {metadataError.status !== null && <>HTTP {metadataError.status} · </>}
              {metadataError.backendCode && <>代碼 <code>{metadataError.backendCode}</code></>}
              {metadataError.requestId && <> · Request <code>{metadataError.requestId}</code></>}
            </div>
          </details>
        )}
      </div>

      <details className="ai-tls-disclosure" open={openTlsByDefault || undefined}>
        <summary>
          <span className="ai-tls-caret" aria-hidden="true">▸</span>
          <Icon name="shield" />
          <span>TLS 與 mTLS</span>
          <span className="muted small" style={{ marginLeft: 'auto', fontWeight: 400 }}>
            {tlsSummary}
          </span>
        </summary>
        <div className="ai-tls-body">
          <p className="small muted" style={{ marginBottom: 14 }}>
            HTTPS 預設使用系統信任 CA；僅在需要私有 CA 或雙向 TLS（mTLS）時上傳。Client Certificate 與 Private Key 必須成對提供，檔案僅於儲存瞬間在記憶體讀取並立即清除。
          </p>
          <div className="ai-field-grid">
            <div className="ai-field full">
              <label htmlFor="ai-tls-ca">自訂 CA 憑證（PEM）</label>
              <div className="ai-filebox">
                <label htmlFor="ai-tls-ca">
                  <Icon name="upload" />
                  <span className="ai-filename">{secretIntent.caName || '選擇 PEM / CRT 檔案…'}</span>
                </label>
                <input
                  id="ai-tls-ca"
                  type="file"
                  accept=".pem,.crt"
                  disabled={!canEdit || isHttp}
                  onChange={e => void handleReadPem(e.target.files?.[0], 'ca')}
                />
                {secretIntent.caName && (
                  <button
                    type="button"
                    className="button small-button"
                    onClick={() => onSecretIntentChange({ ...secretIntent, caPem: '', caName: '' })}
                  >
                    清除
                  </button>
                )}
              </div>
            </div>

            <div className="ai-field">
              <label htmlFor="ai-tls-cert">Client Certificate（PEM）</label>
              <div className="ai-filebox">
                <label htmlFor="ai-tls-cert">
                  <Icon name="upload" />
                  <span className="ai-filename">{secretIntent.clientCertName || '選擇憑證檔案…'}</span>
                </label>
                <input
                  id="ai-tls-cert"
                  type="file"
                  accept=".pem,.crt"
                  disabled={!canEdit || isHttp}
                  onChange={e => void handleReadPem(e.target.files?.[0], 'cert')}
                />
                {secretIntent.clientCertName && (
                  <button
                    type="button"
                    className="button small-button"
                    onClick={() => onSecretIntentChange({ ...secretIntent, clientCertPem: '', clientCertName: '' })}
                  >
                    清除
                  </button>
                )}
              </div>
            </div>

            <div className="ai-field">
              <label htmlFor="ai-tls-key">Client Private Key（PEM）</label>
              <div className="ai-filebox">
                <label htmlFor="ai-tls-key">
                  <Icon name="upload" />
                  <span className="ai-filename">{secretIntent.clientKeyName || '選擇私鑰檔案…'}</span>
                </label>
                <input
                  id="ai-tls-key"
                  type="file"
                  accept=".pem,.key"
                  disabled={!canEdit || isHttp}
                  onChange={e => void handleReadPem(e.target.files?.[0], 'key')}
                />
                {secretIntent.clientKeyName && (
                  <button
                    type="button"
                    className="button small-button"
                    onClick={() => onSecretIntentChange({ ...secretIntent, clientKeyPem: '', clientKeyName: '' })}
                  >
                    清除
                  </button>
                )}
              </div>
            </div>
          </div>

          {partialMtls && (
            <p className="ai-field-error" role="alert">
              Client Certificate 與 Client Private Key 必須成對提供。
            </p>
          )}
          {fileError && (
            <p className="ai-field-error" role="alert">
              {fileError}
            </p>
          )}
        </div>
      </details>

      {hasExisting && dirtySecret && !isHttp && (
        <div className="ai-callout warning" style={{ marginTop: 14, marginBottom: 0 }}>
          <Icon name="alert" />
          <div className="ai-grow">
            <strong>整組憑證替換提醒</strong>
            <p className="small" style={{ marginTop: 4 }}>
              寫入通道採 write-only 版本化儲存（不支援局部讀取合併）。此次上傳會建立新版本，未同時提供的欄位（例如舊有自訂 CA 或 mTLS 金鑰）將不會自動繼承至新版本；舊版本仍保留供既有修訂使用。
            </p>
            <label className="ai-switch" style={{ marginTop: 8 }}>
              <input
                type="checkbox"
                checked={secretIntent.confirmReplaceBundle}
                onChange={e => onSecretIntentChange({ ...secretIntent, confirmReplaceBundle: e.target.checked })}
              />
              <span>我了解並確認以此次輸入內容整組替換新憑證版本</span>
            </label>
          </div>
        </div>
      )}

      {!isNew && canRevoke && onRevokeVersion && metadata && metadata.versions.length > 0 && (
        <details style={{ marginTop: 14 }}>
          <summary className="small muted" style={{ cursor: 'pointer' }}>
            管理歷史憑證版本（{metadata.versions.length}）
          </summary>
          <div style={{ marginTop: 10 }}>
            {metadata.versions
              .slice()
              .sort((a, b) => b.version - a.version)
              .map(v => (
                <div key={v.version} className="ai-list-row">
                  <div className="ai-rev-badge">v{v.version}</div>
                  <div className="ai-grow small">
                    <strong>Version {v.version}</strong>
                    <div className="muted">
                      {v.destroyed ? '已永久銷毀' : v.deleted ? '已標記刪除' : v.version === currentVersion ? '最新' : '歷史版本'}
                      {v.version === pinnedVersion ? ' · 目前修訂釘選' : ''}
                    </div>
                  </div>
                  {!v.destroyed && (
                    revokeTarget === v.version ? (
                      <div className="ai-row-actions">
                        <button
                          type="button"
                          className="button small-button ai-btn-danger"
                          disabled={revokeBusy}
                          onClick={() => {
                            onRevokeVersion(v.version);
                            setRevokeTarget(null);
                          }}
                        >
                          確認銷毀 v{v.version}
                        </button>
                        <button type="button" className="button small-button" onClick={() => setRevokeTarget(null)}>
                          取消
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="button small-button ai-btn-danger"
                        onClick={() => setRevokeTarget(v.version)}
                      >
                        銷毀
                      </button>
                    )
                  )}
                </div>
              ))}
          </div>
        </details>
      )}
    </section>
  );
}
