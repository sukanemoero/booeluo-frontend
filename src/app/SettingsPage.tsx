import './settings.css';
import { useEffect, useState } from 'react';
import { ProfileEditor } from './ProfileEditor.tsx';
import type { AccountPreferences } from './useAccountPreferences.ts';
import type { RuntimeConfig } from './config.ts';
import type { BuildInfo, CoreRegistryAPI } from '../features/core-registry/index.ts';
import { PersonalAnalysisProfilePanel, PersonalSearchProfilePanel } from '../features/core-registry/ui.ts';
import { contentRatingDisplayOptions, type ContentRatingDisplayProps } from '../features/library/index.ts';
import type { Theme } from '../infrastructure/preferences/theme.ts';
import { Link } from '../shared/navigation.tsx';
import { t } from '../shared/text.ts';
import { Notice, PageHeader } from '../shared/ui/common.tsx';
import { useInformationDensity } from '../shared/ui/Information.tsx';
import { parseInformationDensity } from '../shared/ui/information-state.ts';

declare const __BOOELUO_REVISION__: string | null;
const frontendBuild: BuildInfo = {
  component: 'frontend', version: null, channel: null, builtAt: null,
  commit: typeof __BOOELUO_REVISION__ === 'string' ? __BOOELUO_REVISION__ : null,
};

function BuildVersionCard({
  coreRegistry,
  backend,
}: {
  coreRegistry: CoreRegistryAPI | null;
  backend: AccountPreferences['backendBuildInfo'];
}) {
  const [core, setCore] = useState<BuildInfo | null>(null);
  const [worker, setWorker] = useState<BuildInfo | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    const signal = ctrl.signal;
    setCore(null);
    setWorker(null);
    if (coreRegistry?.getBuildInfo)
      void coreRegistry.getBuildInfo({ signal }).then(
        (info) => {
          if (!signal.aborted && info.component === 'core') setCore(info);
        },
        () => {},
      );
    if (backend)
      void backend(signal).then(
        (info) => {
          if (!signal.aborted && info.component === 'backend') setWorker(info);
        },
        () => {},
      );
    return () => ctrl.abort();
  }, [coreRegistry, backend]);
  return (
    <section className="panel settings-panel" aria-label="元件版本資訊">
      <h2>版本資訊</h2>
      <p className="muted small">只列出服務回報的建置資訊，無法查證時顯示「未知」。</p>
      <div className="settings-versions">
        {(
          [
            ['前端', frontendBuild],
            ['Core', core],
            ['Backend', worker],
          ] as const
        ).map(([name, info]) => (
          <div key={name}>
            <h3>{name}</h3>
            <p>{info?.version ?? (info?.commit ? '建置 ' + info.commit.slice(0, 12) : '未知')}</p>
            {info?.commit && (
              <p>
                Commit <code>{info.commit}</code>
              </p>
            )}
            {info?.channel && <p>發行管道 {info.channel}</p>}
            {info?.builtAt && <p>建置時間 {info.builtAt}</p>}
          </div>
        ))}
      </div>
    </section>
  );
}
export function SettingsPage({
  prefs,
  accountPanel,
  config,
  theme,
  onTheme,
  onReset,
  ratingDisplay,
  onRatingDisplayChange,
  coreRegistry,
  personalSession,
  section = 'all',
}: {
  prefs: AccountPreferences;
  accountPanel?: import('react').ReactNode;
  config: RuntimeConfig;
  theme: Theme;
  onTheme: (theme: Theme) => void;
  onReset: () => void;
  coreRegistry?: CoreRegistryAPI | null;
  personalSession?: string | null;
  section?: 'all' | 'interface' | 'account';
} & ContentRatingDisplayProps) {
  const { density } = useInformationDensity();
  const setDensity = prefs.changeDensity;
  const showInterface = section === 'all' || section === 'interface';
  const showAccount = section === 'all' || section === 'account';
  return (
    <div className="settings-workspace">
      <PageHeader
        eyebrow="SYSTEM / PREFERENCES"
        title={section === 'interface' ? '介面與版本' : section === 'account' ? '使用者設定' : t.settings}
        description={
          section === 'interface'
            ? '調整主題與資訊密度會立即套用，並檢視元件版本來源。'
            : section === 'account'
              ? '管理帳號、頭像、內容分級偏好與預設 AI Profile。'
              : coreRegistry
                ? '管理帳號、介面偏好與個人 Profile。'
                : t.preferencesOnly
        }
      />
      <nav className="button-row" aria-label="設定分區">
        <Link
          className={`button small-button${section === 'interface' ? ' primary' : ''}`}
          aria-current={section === 'interface' ? 'page' : undefined}
          href="/settings/interface"
        >
          介面與版本
        </Link>
        <Link
          className={`button small-button${section === 'account' ? ' primary' : ''}`}
          aria-current={section === 'account' ? 'page' : undefined}
          href="/settings/account"
        >
          使用者設定
        </Link>
        {section !== 'all' && (
          <Link className="button small-button" href="/settings">
            總覽
          </Link>
        )}
      </nav>
      <div role="status" className="panel panel-body">
        {prefs.status === 'failed' ? (
          <>
            未能確認設定，已停止同步。請確認登入、圖片可見性或其他分頁的變更。
            <button className="button" onClick={prefs.reload}>
              重新讀取帳號設定
            </button>
          </>
        ) : prefs.status === 'loading' ? (
          '正在讀取帳號設定…'
        ) : prefs.status === 'saving' ? (
          '正在同步…'
        ) : prefs.status === 'ready' ? (
          '設定已同步至目前帳號。'
        ) : prefs.status === 'readonly' ? (
          '帳號只有讀取權限，變更只會套用於本次瀏覽。'
        ) : (
          '目前未啟用帳號同步，介面設定在本機套用。'
        )}
      </div>
      {showAccount && prefs.saved && (
        <ProfileEditor
          key={prefs.revision + ':' + String(prefs.saved.displayName) + ':' + String(prefs.saved.avatarPostId)}
          prefs={prefs}
        />
      )}
      {showAccount && accountPanel}
      {showInterface && (
        <section className="panel settings-panel">
          <h2>{t.theme}</h2>
          <div className="theme-options">
            {(['light', 'dark', 'system'] as const).map((value) => (
              <label className={`theme-option ${theme === value ? 'selected' : ''}`} key={value}>
                <input
                  type="radio"
                  name="theme"
                  value={value}
                  checked={theme === value}
                  onChange={() => onTheme(value)}
                />
                <span className={`theme-swatch swatch-${value}`} />
                <span>{value === 'light' ? t.themeLight : value === 'dark' ? t.themeDark : t.themeSystem}</span>
              </label>
            ))}
          </div>
          <label className="information-density-setting">
            資訊密度
            <select
              value={density}
              onChange={(event) => setDensity(parseInformationDensity(event.target.value))}
              aria-describedby="information-density-help"
            >
              <option value="comfortable">一般：摘要優先</option>
              <option value="compact">緊湊：減少列距</option>
              <option value="technical">技術：預設展開診斷</option>
            </select>
          </label>
          <p id="information-density-help" className="muted small">
            調整立即生效，不影響權限或搜尋結果。
          </p>
          <button
            className="button"
            onClick={() => {
              setDensity('comfortable');
              if (section === 'all' && !personalSession) onRatingDisplayChange('show');
              onReset();
            }}
          >
            {t.resetPreferences}
          </button>
        </section>
      )}
      {showAccount && (
        <section className="panel settings-panel">
          <fieldset className="rating-preferences" aria-describedby="rating-display-help">
            <legend>成人內容顯示</legend>
            {contentRatingDisplayOptions.map((option) => (
              <label key={option.value}>
                <input
                  type="radio"
                  name="rating-display"
                  value={option.value}
                  checked={ratingDisplay === option.value}
                  onChange={() => onRatingDisplayChange(option.value)}
                />
                <span>{option.label}</span>
              </label>
            ))}
            <p id="rating-display-help" className="muted small">
              同時考量原圖與已完成的 AI 分級。遮蔽不會修改圖片、正式標籤、分級結果或存取權限。
            </p>
          </fieldset>
        </section>
      )}
      {showAccount &&
        coreRegistry &&
        personalSession &&
        coreRegistry.getPersonalAnalysisProfile &&
        coreRegistry.setPersonalAnalysisProfile && (
          <PersonalAnalysisProfilePanel key={`analysis:${personalSession}`} api={coreRegistry} />
        )}
      {showAccount &&
        coreRegistry &&
        personalSession &&
        coreRegistry.getPersonalSearchProfile &&
        coreRegistry.setPersonalSearchProfile && (
          <PersonalSearchProfilePanel key={`search:${personalSession}`} api={coreRegistry} />
        )}
      {showAccount && coreRegistry && !personalSession && (
        <Notice>登入並取得 Core 授權後可設定個人預設 AI Profile。</Notice>
      )}
      {showInterface && (
        <BuildVersionCard
          backend={prefs.backendBuildInfo}
          coreRegistry={prefs.saved && prefs.features.build_info_v1 === true ? (coreRegistry ?? null) : null}
        />
      )}
      {showInterface && (
        <>
          <Notice>{t.configRestart}</Notice>
          <details className="panel config-details">
            <summary>{t.configSnapshot}</summary>
            <pre>{JSON.stringify(config, null, 2)}</pre>
          </details>
        </>
      )}
    </div>
  );
}
