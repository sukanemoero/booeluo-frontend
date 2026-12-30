import type { RuntimeConfig } from './config.ts';
import type { CoreRegistryAPI } from '../features/core-registry/index.ts';
import { PersonalAnalysisProfilePanel, PersonalSearchProfilePanel } from '../features/core-registry/ui.ts';
import { contentRatingDisplayOptions,type ContentRatingDisplayProps } from '../features/library/index.ts';
import type { Theme } from '../infrastructure/preferences/theme.ts';
import { t } from '../shared/text.ts';
import { Notice, PageHeader } from '../shared/ui/common.tsx';
import { useInformationDensity } from '../shared/ui/Information.tsx';
import { parseInformationDensity } from '../shared/ui/information-state.ts';
export function SettingsPage({ accountPanel, config, theme, onTheme, onReset,ratingDisplay,onRatingDisplayChange,coreRegistry,personalSession }: {
  accountPanel?: import("react").ReactNode;
  config: RuntimeConfig;
  theme: Theme;
  onTheme: (theme: Theme) => void;
  onReset: () => void;
  coreRegistry?:CoreRegistryAPI|null;
  personalSession?:string|null;
} & ContentRatingDisplayProps) {
  const { density, setDensity } = useInformationDensity();
  return <>
    <PageHeader eyebrow="SYSTEM / PREFERENCES" title={t.settings} description={coreRegistry?'管理帳號、介面偏好與個人 Profile。':t.preferencesOnly} />
    {accountPanel}
    <section className="panel settings-panel">
      <h2>{t.theme}</h2>
      <div className="theme-options">{(['light', 'dark', 'system'] as const).map((value) => <label className={`theme-option ${theme === value ? 'selected' : ''}`} key={value}>
        <input type="radio" name="theme" value={value} checked={theme === value} onChange={() => onTheme(value)} />
        <span className={`theme-swatch swatch-${value}`} />
        <span>{value === 'light' ? t.themeLight : value === 'dark' ? t.themeDark : t.themeSystem}</span>
      </label>)}</div>
      <label className="information-density-setting">資訊密度
        <select value={density} onChange={event => setDensity(parseInformationDensity(event.target.value))} aria-describedby="information-density-help">
          <option value="comfortable">一般：摘要優先</option>
          <option value="compact">緊湊：減少列距</option>
          <option value="technical">技術：預設展開診斷</option>
        </select>
      </label>
      <p id="information-density-help" className="muted small">只影響目前分頁的介面，不改變權限或搜尋結果；重新整理後恢復一般模式。</p>
      <fieldset className="rating-preferences" aria-describedby="rating-display-help">
        <legend>成人內容顯示</legend>
        {contentRatingDisplayOptions.map(option=><label key={option.value}>
          <input type="radio" name="rating-display" value={option.value} checked={ratingDisplay===option.value} onChange={()=>onRatingDisplayChange(option.value)}/>
          <span>{option.label}</span>
        </label>)}
        <p id="rating-display-help" className="muted small">依 AI 分級調整本次瀏覽的圖片顯示，重新整理後恢復預設。遮蔽不會修改圖片、正式標籤、分級結果或存取權限。</p>
      </fieldset>
      <button className="button" onClick={() => { setDensity('comfortable'); onRatingDisplayChange('show'); onReset(); }}>{t.resetPreferences}</button>
    </section>
    {coreRegistry&&personalSession&&coreRegistry.getPersonalAnalysisProfile&&coreRegistry.setPersonalAnalysisProfile&&
      <PersonalAnalysisProfilePanel key={`analysis:${personalSession}`} api={coreRegistry}/>}
    {coreRegistry&&personalSession&&coreRegistry.getPersonalSearchProfile&&coreRegistry.setPersonalSearchProfile&&
      <PersonalSearchProfilePanel key={`search:${personalSession}`} api={coreRegistry}/>}
    {coreRegistry&&!personalSession&&<Notice>登入並取得 Core 授權後可設定個人預設 AI Profile。</Notice>}
    <Notice>{t.configRestart}</Notice>
    <details className="panel config-details">
      <summary>{t.configSnapshot}</summary>
      <pre>{JSON.stringify(config, null, 2)}</pre>
    </details>
  </>;
}
