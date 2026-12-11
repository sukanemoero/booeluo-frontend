import { StrictMode } from 'react';
import { NavigationProvider } from './shared/navigation.tsx';
import { createBrowserNavigation } from './infrastructure/navigation/history.ts';
import { createRoot } from 'react-dom/client';
import { App } from './app/App.tsx';
import { parseConfig } from './app/config.ts';
import { createScope, type AppScope } from './app/composition.ts';
import { loadRuntimeConfig } from './infrastructure/config/load.ts';
import { ErrorBoundary } from './shared/ui/ErrorBoundary.tsx';
import { Loading } from './shared/ui/common.tsx';
import { t } from './shared/text.ts';
import './styles.css';
import './stabilization.css';
import './information.css';
const element = document.getElementById('root');
if (!element) throw new Error('Missing root element.');
const root = createRoot(element);
const navigation = createBrowserNavigation(window);
root.render(<div className="startup"><Loading /></div>);
let scope: AppScope | undefined;
let active = true;
void loadRuntimeConfig(parseConfig).then((config) => {
  if (!active) return;
  scope = createScope(config);
  root.render(<StrictMode><ErrorBoundary><NavigationProvider navigation={navigation}><App scope={scope} /></NavigationProvider></ErrorBoundary></StrictMode>);
}, () => {
  if (active) root.render(<section className="fatal" role="alert"><p className="eyebrow">CONFIGURATION ERROR</p><h1>{t.startupError}</h1><p>{t.startupHelp}</p><button className="button" onClick={() => window.location.reload()}>{t.reload}</button></section>);
});
if (import.meta.hot) import.meta.hot.dispose(() => { active = false; scope?.dispose(); root.unmount(); });
