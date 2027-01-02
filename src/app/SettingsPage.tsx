import './settings.css';
import { useEffect, useState } from 'react';
import { ProfileEditor } from './ProfileEditor.tsx';
import type { AccountPreferences } from './useAccountPreferences.ts';
import type { RuntimeConfig } from './config.ts';
import type { BuildInfo, CoreRegistryAPI } from '../features/core-registry/index.ts';
import { PersonalAnalysisProfilePanel, PersonalSearchProfilePanel } from '../features/core-registry/ui.ts';
import { contentRatingDisplayOptions, type ContentRatingDisplayProps, type LibraryAPI } from '../features/library/index.ts';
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
      <p className="muted small">
        Security (OIDC) 與 Keycloak 的建置版本目前未由後端版本 API 回報，因此無法於此查證。
      </p>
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
  library = null,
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
  library?: LibraryAPI | null;
  section?: 'all' | 'interface' | 'account';
} & ContentRatingDisplayProps) {
  const { density } = useInformationDensity();
  const setDensity = prefs.changeDensity;
  const hubOnly = section === 'all' && Boolean(coreRegistry);
  const showInterface = section === 'interface' || (section === 'all' && !coreRegistry);
  const showAccount = section === 'account' || (section === 'all' && !coreRegistry);
  const ratingOptionLabel = (option: (typeof contentRatingDisplayOptions)[number]) => {
    if (coreRegistry && option.value === 'conceal_high') return `${option.label}（Core 新帳號預設）`;
    if (!coreRegistry && option.value === 'show') return `${option.label}（離線／本機預設）`;
    return option.label;
  };
  const currentRatingLabel = contentRatingDisplayOptions.find((o) => o.value === ratingDisplay)?.shortLabel ?? ratingDisplay;
  const themeLabel = theme === 'light' ? t.themeLight : theme === 'dark' ? t.themeDark : t.themeSystem;
  const densityLabel = density === 'compact' ? '緊湊' : density === 'technical' ? '技術' : '一般';
  return (
    <div className="settings-workspace">
      <PageHeader
        eyebrow="SYSTEM / PREFERENCES"
        title={section === 'interface' ? '介面與版本' : section === 'account' ? '使用者設定' : t.settings}
        description={
          section === 'interface'
            ? '調整主題與資訊密度會立即套用，並檢視可查證的元件版本。'
            : section === 'account'
              ? '管理帳號、個人資料（需按儲存）、內容分級偏好（立即套用）與個人預設 AI Profile。'
              : coreRegistry
                ? '選擇要調整的設定分區；介面偏好與使用者帳號已分頁管理。'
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
        <p className="muted small" style={{ marginTop: 4 }}>
          即時套用項目（主題、資訊密度、成人內容顯示）：
          {prefs.status === 'ready'
            ? '修改後立即同步至目前 Core 帳號。'
            : prefs.status === 'readonly'
              ? '目前帳號唯讀，僅套用於本次瀏覽。'
              : '僅套用於本機瀏覽器。'}
          {coreRegistry ? ' 個人資料（顯示名稱與頭像）須在「使用者設定」按儲存送出。' : ''}
        </p>
      </div>
      {hubOnly && (
        <div className="settings-hub-grid" aria-label="設定分區總覽">
          <section className="panel settings-panel">
            <h2>介面與版本</h2>
            <p className="muted small">
              外觀主題、資訊密度、重設介面偏好、各元件建置版本與公開前端設定快照。
            </p>
            <p className="small">
              目前設定：主題 <strong>{themeLabel}</strong> · 資訊密度 <strong>{densityLabel}</strong>
            </p>
            <div className="button-row">
              <Link className="button primary" href="/settings/interface">
                前往介面與版本
              </Link>
            </div>
          </section>
          <section className="panel settings-panel">
            <h2>使用者設定</h2>
            <p className="muted small">
              個人顯示名稱與安全頭像、帳號安全管理、成人內容顯示偏好，以及個人預設分析與搜尋 AI Profile。
            </p>
            <p className="small">
              目前設定：內容顯示 <strong>{currentRatingLabel}</strong>
              {prefs.saved?.displayName ? ` · 顯示名稱「${prefs.saved.displayName}」` : ''}
            </p>
            <div className="button-row">
              <Link className="button primary" href="/settings/account">
                前往使用者設定
              </Link>
              <Link className="button" href="/settings/account#personal-search-profile">
                個人搜尋預設
              </Link>
            </div>
          </section>
        </div>
      )}
      {showAccount && prefs.saved && (
        <ProfileEditor
          key={prefs.revision + ':' + String(prefs.saved.displayName) + ':' + String(prefs.saved.avatarPostId)}
          prefs={prefs}
          library={library}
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
                <span>{ratingOptionLabel(option)}</span>
              </label>
            ))}
            <p id="rating-display-help" className="muted small">
              同時考量原圖與已完成的 AI 分級；變更會立即生效，不會修改圖片、正式標籤、分級結果或存取權限。
              {coreRegistry
                ? prefs.saved
                  ? ratingDisplay !== 'conceal_high'
                    ? ' Core 新帳號預設為「遮蔽 Q/E」，目前套用的是此帳號已保存的個人偏好。'
                    : ' 目前與 Core 新帳號預設一致（遮蔽 Q/E）。'
                  : ' 登入並讀取 Core 偏好前以保守遮蔽模式保護預覽。'
                : ' 離線／本機模式預設為「顯示所有圖片」。'}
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
