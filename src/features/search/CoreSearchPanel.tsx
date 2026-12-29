import { useCallback, useEffect, useRef, useState } from 'react';
import { safeError } from '../../core/errors.ts';
import { Link } from '../../shared/navigation.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import { Notice } from '../../shared/ui/common.tsx';
import { useRefreshingRequest } from '../../shared/use-request.ts';
import type { CoreRegistryAPI, CoreSearchResponse } from '../core-registry/index.ts';

export function CoreSearchPanel({
  coreRegistry,
  personalSession,
  limit,
}: {
  coreRegistry: CoreRegistryAPI;
  personalSession: string | null;
  limit: number;
}) {
  const [profileId, setProfileId] = useState('');
  const [mode, setMode] = useState<'text_query' | 'stored_vector'>('text_query');
  const [queryText, setQueryText] = useState('');
  const [sourcePostId, setSourcePostId] = useState('');
  const [topK, setTopK] = useState(String(Math.min(100, Math.max(1, limit))));
  const [rerankEnabled, setRerankEnabled] = useState(false);
  const [rerankCandidates, setRerankCandidates] = useState('40');
  const [rerankReturn, setRerankReturn] = useState('12');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CoreSearchResponse | null>(null);
  const pending = useRef<AbortController | null>(null);

  const profilesReq = useRefreshingRequest(useCallback(
    (signal: AbortSignal) => coreRegistry.listResources({ kind: 'profile', state: 'active', workflow_contract: 'search' }, { signal }),
    [coreRegistry],
  ));
  const defaultReq = useRefreshingRequest(useCallback(
    (signal: AbortSignal) => (personalSession && coreRegistry.getPersonalSearchProfile
      ? coreRegistry.getPersonalSearchProfile({ signal })
      : Promise.resolve(null)),
    [coreRegistry, personalSession],
  ));

  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, []);

  // Preselect personal search profile default when ready and user hasn't picked one yet.
  useEffect(() => {
    if (!profileId && defaultReq.phase === 'success' && defaultReq.data?.state === 'ready') {
      setProfileId(String(defaultReq.data.profile.resourceId));
    }
  }, [profileId, defaultReq.phase, defaultReq.data]);

  const activeProfiles = (profilesReq.phase === 'success' ? profilesReq.data.items : [])
    .filter(p => p.kind === 'profile' && p.state === 'active' && p.activeRevisionId !== null);

  async function runSearch() {
    if (pending.current || !coreRegistry.runCoreSearch) return;
    const pid = Number(profileId);
    if (!Number.isInteger(pid) || pid < 1) {
      setError('請先選擇一個 Active Search Profile。');
      return;
    }
    const k = Math.max(1, Math.min(100, Number(topK) || 20));
    if (mode === 'text_query' && !queryText.trim()) {
      setError('請輸入搜尋查詢文字。');
      return;
    }
    if (mode === 'stored_vector' && (!/^[1-9][0-9]{0,15}$/.test(sourcePostId.trim()))) {
      setError('請輸入有效的 Core Post ID。');
      return;
    }
    const ctrl = new AbortController();
    pending.current = ctrl;
    setBusy(true);
    setError(null);
    try {
      const cand = Math.max(1, Math.min(100, Number(rerankCandidates) || 40));
      const ret = Math.max(1, Math.min(cand, Number(rerankReturn) || 12));
      const selected = activeProfiles.find(p => p.id === pid);
      const res = await coreRegistry.runCoreSearch({
        profile_id: pid,
        ...(selected?.activeRevisionId ? { profile_revision_id: selected.activeRevisionId } : {}),
        mode,
        ...(mode === 'text_query' ? { query_text: queryText.trim() } : { source_post_id: Number(sourcePostId.trim()) }),
        top_k: k,
        ...(rerankEnabled ? { rerank: true, rerank_candidates: cand, rerank_return: ret } : { rerank: false }),
      }, { signal: ctrl.signal });
      if (pending.current === ctrl) setResult(res);
    } catch (e) {
      if (pending.current === ctrl) setError(safeError(e).message);
    } finally {
      if (pending.current === ctrl) { pending.current = null; setBusy(false); }
    }
  }

  return <section className="panel panel-body search-workspace" aria-label="Core Search 與 Rerank">
    <h2>Core Search（Search Profile + Rerank）</h2>
    <p className="muted small">使用 Core 授權的 Search Profile 執行向量檢索與選用 Rerank；僅回傳目前帳號在 Core 中有權讀取的圖片。</p>

    <form onSubmit={e => { e.preventDefault(); void runSearch(); }}>
      <div className="search-fields">
        <label>Search Profile
          <select value={profileId} disabled={busy} onChange={e => setProfileId(e.target.value)}>
            <option value="">請選擇 Search Profile</option>
            {activeProfiles.map(p => (
              <option key={p.id} value={String(p.id)}>
                {p.name} · Revision #{p.activeRevisionId}
              </option>
            ))}
          </select>
        </label>
        <label>檢索方式
          <select value={mode} disabled={busy} onChange={e => setMode(e.target.value as 'text_query' | 'stored_vector')}>
            <option value="text_query">文字語意搜尋（text_query）</option>
            <option value="stored_vector">依已儲存向量搜尋（stored_vector）</option>
          </select>
        </label>
        <label>Top K（1–100）
          <input type="number" min={1} max={100} value={topK} disabled={busy} onChange={e => setTopK(e.target.value)} />
        </label>
      </div>

      {mode === 'text_query' ? (
        <label className="search-query-label" style={{ marginTop: 12 }}>查詢文字
          <textarea rows={2} maxLength={2048} value={queryText} disabled={busy} placeholder="輸入想尋找的畫面描述…" onChange={e => setQueryText(e.target.value)} />
        </label>
      ) : (
        <label className="search-query-label" style={{ marginTop: 12 }}>來源 Core Post ID
          <input type="text" inputMode="numeric" value={sourcePostId} disabled={busy} placeholder="例如 42" onChange={e => setSourcePostId(e.target.value)} />
        </label>
      )}

      <div className="search-fields" style={{ marginTop: 12 }}>
        <label className="checkbox-label">
          <input type="checkbox" checked={rerankEnabled} disabled={busy} onChange={e => setRerankEnabled(e.target.checked)} />
          啟用 Rerank 重排（需 Profile 綁定 rerank 角色）
        </label>
        {rerankEnabled && <>
          <label>Rerank 候選上限（1–100）
            <input type="number" min={1} max={100} value={rerankCandidates} disabled={busy} onChange={e => setRerankCandidates(e.target.value)} />
          </label>
          <label>Rerank 回傳筆數
            <input type="number" min={1} max={100} value={rerankReturn} disabled={busy} onChange={e => setRerankReturn(e.target.value)} />
          </label>
        </>}
      </div>

      <div className="button-row" style={{ marginTop: 14 }}>
        <button type="submit" className="button primary" disabled={busy || !profileId}>
          <Icon name="search" />{busy ? '搜尋中…' : '執行 Core 搜尋'}
        </button>
        <Link className="button small-button" href="/settings">管理個人預設 Search Profile</Link>
      </div>
    </form>

    {error && <p role="alert" className="search-warning search-message" style={{ marginTop: 12 }}>{error}</p>}

    {result && <div style={{ marginTop: 16 }}>
      <p className="small muted">
        Profile #{result.profileId} (rev #{result.profileRevisionId}) · 空間 <code>{result.vectorSpaceKey}</code> · 表示 <code>{result.targetRepresentation}</code> · 共 {result.items.length} 筆
        {result.rerankApplied && ' · 已套用 Rerank'}
        {result.rerankFallback && ` · Rerank 已降級回向量排序（${result.rerankError ?? 'optional fallback'}）`}
      </p>
      {result.items.length === 0 ? (
        <Notice>找不到符合條件且您有權檢視的圖片。</Notice>
      ) : (
        <ul className="search-core-results" style={{ display: 'grid', gap: 8, marginTop: 10 }}>
          {result.items.map(hit => (
            <li key={`${hit.postId}-${hit.rank}`} className="panel panel-body" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div>
                <strong>#{hit.rank} · Post #{hit.postId}</strong>
                <div className="small muted">
                  Asset <code>{hit.assetId}</code>
                  {hit.distance !== null ? ` · distance ${hit.distance.toFixed(4)}` : ''}
                  {hit.rerankScore !== null ? ` · rerank ${hit.rerankScore.toFixed(4)}` : ''}
                </div>
              </div>
              <Link className="button small-button" href={`/posts/core/${hit.postId}`}>開啟圖片</Link>
            </li>
          ))}
        </ul>
      )}
    </div>}
  </section>;
}
