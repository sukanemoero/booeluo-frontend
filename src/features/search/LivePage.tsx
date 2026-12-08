import { useCallback, useEffect, useRef, useState } from 'react';
import { safeError } from '../../core/errors.ts';
import { useRequest } from '../../shared/use-request.ts';
import { Badge, EmptyState, Loading, Notice, OfflineState, PageHeader } from '../../shared/ui/common.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import type { LiveTextSearch, TextResultSet } from './live.ts';
import { t } from '../../shared/text.ts';
function ResultPreview({ id }: { id: string }) {
  const [failed, setFailed] = useState(false);
  return <div className="post-placeholder">{failed ? <Icon name="image" /> : <img className="live-thumbnail" loading="lazy" decoding="async" alt="授權搜尋結果縮圖" src={`/v1/assets/${id}/media/preview`} onError={() => setFailed(true)} />}</div>;
}
export function LiveSearchPage({ api, limit }: { api: LiveTextSearch; limit: number }) {
  const catalog = useRequest(useCallback((signal: AbortSignal) => api.listSpaces({ signal }), [api]));
  const [text,setText] = useState(''); const [space,setSpace] = useState(''); const [profile,setProfile] = useState('');
  const [approved,setApproved] = useState(false); const [busy,setBusy] = useState(false);
  const [result,setResult] = useState<TextResultSet | null>(null); const [error,setError] = useState('');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, []);
  const spaces = catalog.phase === 'success' ? catalog.data : [];
  const selected = spaces.find((s) => s.id === space) ?? spaces[0];
  const selectedProfile = selected?.profiles.includes(profile) ? profile : selected?.profiles[0];
  async function submit() {
    if (!selected || !selectedProfile || !approved || !text.trim() || pending.current) return;
    const ctrl = new AbortController(); pending.current = ctrl; setBusy(true); setError(''); setApproved(false);
    try { const value = await api.search(selected.id, selectedProfile, text, Math.min(100,limit), true, { signal: ctrl.signal }); if (pending.current === ctrl) setResult(value); }
    catch (e) { if (pending.current === ctrl) setError(safeError(e).message + '（不會自動重送查詢）'); }
    finally { if (pending.current === ctrl) { pending.current = null; setBusy(false); } }
  }
  return <>
    <PageHeader eyebrow="EXPLORE / SEMANTIC SEARCH" title={t.search} description={t.semanticHelp} />
    <div className="tabs"><button aria-pressed="true">{t.textMode}</button><button disabled>{t.imageMode}</button><button disabled>{t.regionMode}</button></div>
    {catalog.phase === 'loading' ? <Loading /> : catalog.phase === 'error' ? <OfflineState error={catalog.error} retry={catalog.refresh} /> : <form className="panel search-workspace" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <label className="field-label">向量空間<select value={selected?.id ?? ''} disabled={busy || !selected} onChange={(e) => { setSpace(e.target.value); setProfile(''); }}>
        {!selected && <option value="">無可用空間</option>}{spaces.map((s) => <option key={s.id} value={s.id}>{s.id} · {s.metric} · {s.dimension}d</option>)}
      </select></label>
      <label className="field-label">查詢 Profile<select value={selectedProfile ?? ''} disabled={busy || !selectedProfile} onChange={(e) => setProfile(e.target.value)}>{(selected?.profiles ?? []).map((p) => <option key={p} value={p}>{p}</option>)}</select></label>
      <label className="field-label" htmlFor="semantic-query">{t.searchQuery}</label><textarea id="semantic-query" rows={3} maxLength={1000} value={text} disabled={busy} onChange={(e) => { setText(e.target.value); setApproved(false); }} />
      <label className="checkbox-label"><input type="checkbox" checked={approved} disabled={busy} onChange={(e) => setApproved(e.target.checked)} />我確認這次查詢文字可由後端送往已核准的模型服務。</label>
      <div className="search-controls"><span className="muted small">{selected ? '僅在提交時執行搜尋。' : t.noSpace}</span><button className="button primary" disabled={!selectedProfile || !text.trim() || !approved || busy}><Icon name="search" />{busy ? '搜尋中' : t.submitSearch}</button></div>
      {error && <p role="alert">{error}</p>}
    </form>}
    {result && <section className="panel gallery-panel"><div className="panel-body"><h2>搜尋結果</h2><p className="muted small">{result.items.length} 筆 · Set {result.id}{result.hidden ? ` · ${result.hidden} 筆未授權` : ''}</p></div>{result.items.length === 0 ? <EmptyState /> : <div className="post-results grid">{result.items.map((item,i) => <article className="post-card" key={`${item.assetId}:${item.revision}:${i}`}><ResultPreview key={item.assetId} id={item.assetId} /><strong>{item.assetId.slice(0,8)} · r{item.revision}</strong><Badge>{item.distance === null ? '未提供距離' : `${item.metric ?? 'distance'}: ${item.distance.toFixed(4)}`}</Badge></article>)}</div>}</section>}
    <Notice>相似度不是機率；搜尋結果使用後端授權的 asset identity，未假定其 Booru Post ID。</Notice>
  </>;
}
