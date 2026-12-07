import type { RuntimeConfig } from './config.ts';
import type { Theme } from '../infrastructure/preferences/theme.ts';
import { t } from '../shared/text.ts';
import { Notice, PageHeader } from '../shared/ui/common.tsx';
export function SettingsPage({ config, theme, onTheme, onReset }: {
  config: RuntimeConfig;
  theme: Theme;
  onTheme: (theme: Theme) => void;
  onReset: () => void;
}) {
  return <>
    <PageHeader eyebrow="SYSTEM / PREFERENCES" title={t.settings} description={t.preferencesOnly} />
    <section className="panel settings-panel">
      <h2>{t.theme}</h2>
      <div className="theme-options">{(['light', 'dark', 'system'] as const).map((value) => <label className={`theme-option ${theme === value ? 'selected' : ''}`} key={value}>
        <input type="radio" name="theme" value={value} checked={theme === value} onChange={() => onTheme(value)} />
        <span className={`theme-swatch swatch-${value}`} />
        <span>{value === 'light' ? t.themeLight : value === 'dark' ? t.themeDark : t.themeSystem}</span>
      </label>)}</div>
      <button className="button" onClick={onReset}>{t.resetPreferences}</button>
    </section>
    <Notice>{t.configRestart}</Notice>
    <details className="panel config-details">
      <summary>{t.configSnapshot}</summary>
      <pre>{JSON.stringify(config, null, 2)}</pre>
    </details>
  </>;
}
