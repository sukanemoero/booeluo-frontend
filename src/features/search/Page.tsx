import { useCallback, useState } from 'react';
import { useRequest } from '../../shared/use-request.ts';
import { t } from '../../shared/text.ts';
import { Link } from '../../shared/navigation.tsx';
import { Loading, Notice, OfflineState, PageHeader } from '../../shared/ui/common.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import type { SearchAPI } from './contract.ts';
export function SearchPage({ api }: {
  api: SearchAPI;
}) {
  const [query, setQuery] = useState('');
  const spaces = useRequest(useCallback((signal: AbortSignal) => api.listSpaces({ signal }), [api]));
  return <>
    <PageHeader eyebrow="EXPLORE / SEMANTIC SEARCH" title={t.search} description={t.semanticHelp} />
    <div className="tabs">
      <button aria-pressed="true">{t.textMode}</button>
      <button disabled title={t.advancedUnavailable}>{t.imageMode}</button>
      <button disabled title={t.advancedUnavailable}>{t.regionMode}</button>
      <Link href="/posts">
        {t.nativeSearch}
        <Icon name="arrow" />
      </Link>
    </div>
    <section className="panel search-workspace">
      <label className="field-label" htmlFor="semantic-query">{t.searchQuery}</label>
      <textarea id="semantic-query" maxLength={1000} rows={3} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t.searchQuery} />
      <div className="search-controls">
        <span className="muted small">{t.noSpace}</span>
        <button className="button primary" disabled title={t.noSpace}>
          <Icon name="search" />
          {t.submitSearch}
        </button>
      </div>
    </section>
    {spaces.phase === 'loading' ? <Loading primary /> : <div className="panel">{spaces.phase === 'error' ? <OfflineState error={spaces.error} retry={spaces.refresh} compact /> : <div className="empty-state"><p>{t.advancedUnavailable}</p></div>}</div>}
    <Notice>{t.metricNote}</Notice>
  </>;
}
