import type { RuntimeConfig } from './config.ts';
import type { Theme } from '../infrastructure/preferences/theme.ts';
import { t } from '../shared/text.ts';
import { Notice, PageHeader } from '../shared/ui/common.tsx';
import { useInformationDensity } from '../shared/ui/Information.tsx';
import { parseInformationDensity } from '../shared/ui/information-state.ts';
export function SettingsPage({ config, theme, onTheme, onReset }: {
  config: RuntimeConfig;
  theme: Theme;
  onTheme: (theme: Theme) => void;
  onReset: () => void;
}) {
  const { density, setDensity } = useInformationDensity();
  return <>
    <PageHeader eyebrow="SYSTEM / PREFERENCES" title={t.settings} description={t.preferencesOnly} />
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
      <button className="button" onClick={() => { setDensity('comfortable'); onReset(); }}>{t.resetPreferences}</button>
    </section>
    <Notice>{t.configRestart}</Notice>
    <details className="panel config-details">
      <summary>{t.configSnapshot}</summary>
      <pre>{JSON.stringify(config, null, 2)}</pre>
    </details>
  </>;
}
