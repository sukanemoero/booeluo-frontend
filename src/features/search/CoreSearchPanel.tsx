import { useCallback, useEffect, useRef, useState } from 'react';
import { safeError } from '../../core/errors.ts';
import { Link } from '../../shared/navigation.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import { Notice } from '../../shared/ui/common.tsx';
import { useRefreshingRequest } from '../../shared/use-request.ts';
import type { CoreRegistryAPI, CoreSearchResponse } from '../core-registry/index.ts';
import {
  editSearchDraft, initialSearchDraft, isActiveSearchProfile, pinnedSearchProfile,
  searchPlan, searchRequest, type SearchDraft, type SearchPlan,
} from './core-search-plan.ts';

import { CheckedPreview } from '../library/ui.ts';
import { concealContentRating, type LibraryAPI,type ContentRatingDisplay } from '../library/index.ts';
type PreviewProps={library:LibraryAPI|undefined;ratingDisplay:ContentRatingDisplay;seed:string};
type SearchProps = PreviewProps & { coreRegistry: CoreRegistryAPI; personalSession: string | null; limit: number };

export function CoreSearchPanel(props: SearchProps) {
  return <ProfilePicker key={props.personalSession ?? 'anonymous'} {...props} />;
}

function ProfilePicker({ coreRegistry, personalSession, limit,...preview }: SearchProps) {
  const [choice, setChoice] = useState<string | null>(null);
  const [trail, setTrail] = useState<readonly string[]>([]);
  const after = trail.at(-1);
  const profiles = useRefreshingRequest(useCallback(
    (signal: AbortSignal) => coreRegistry.listResources({
      kind: 'profile', state: 'active', workflow_contract: 'search', ...(after ? { after } : {}),
    }, { signal }), [coreRegistry, after],
  ));
  const preference = useRefreshingRequest(useCallback(
    (signal: AbortSignal) => personalSession && coreRegistry.getPersonalSearchProfile
      ? coreRegistry.getPersonalSearchProfile({ signal }) : Promise.resolve(null),
    [coreRegistry, personalSession],
  ));

  const page = profiles.phase === 'success' && !profiles.checking ? profiles.data : null;
  const rows = (page?.items ?? []).filter(isActiveSearchProfile);
  const pin = preference.data?.state === 'ready' ? preference.data.profile : null;
  const saved = pinnedSearchProfile(rows, pin);
  const selected = rows.find(row => String(row.id) === (choice ?? String(saved?.id)));
  const revision = useRefreshingRequest(useCallback(
    (signal: AbortSignal) => selected
      ? coreRegistry.getRevision(selected.id, selected.activeRevisionId, undefined, { signal })
      : Promise.resolve(null),
    [coreRegistry, selected],
  ));
  const plan = selected && revision.data && !revision.checking ? searchPlan(selected, revision.data, limit) : null;
  const next = page?.next;
  function reload() {
    setChoice(null);
    setTrail([]);
    profiles.refresh();
    preference.refresh();
  }

  return <section className="panel panel-body search-workspace" aria-label="Core Search 與 Rerank">
    <h2>Core 搜尋與重排</h2>
    <div className="search-fields">
      <label>搜尋 Profile
        <select value={selected?.id ?? ''} disabled={!rows.length} onChange={e => setChoice(e.target.value)}>
          <option value="">{profiles.checking ? '正在讀取…' : '請選擇搜尋 Profile'}</option>
          {rows.map(p => <option key={p.id} value={p.id}>
            {p.name} · 版本 #{p.activeRevisionId}{p.id === saved?.id ? '（個人預設）' : ''}
          </option>)}
        </select>
      </label>
      <div className="button-row">
        {!!trail.length && <button type="button" className="button small-button" onClick={() => {
          setChoice(null); setTrail(trail.slice(0, -1));
        }}>上一頁</button>}
        {next && !trail.includes(next) && <button type="button" className="button small-button" onClick={() => {
          setChoice(null); setTrail([...trail, next]);
        }}>下一頁</button>}
        <button type="button" className="button small-button" onClick={reload} disabled={profiles.checking}>重新整理</button>
        <Link className="button small-button" href="/settings/account#personal-search-profile">管理個人預設</Link>
      </div>
    </div>
    {profiles.phase === 'error' && (
      <div className="panel panel-body" role="alert">
        {profiles.error.code === 'forbidden' ? (
          <>
            <strong>目前帳號缺少搜尋 Profile 讀取權限</strong>
            <p className="small muted">需要 <code>core.registry.read</code> 權限才能讀取搜尋 Profile。請確認帳號權限或聯絡管理員。</p>
            <div className="button-row" style={{ marginTop: 8 }}>
              <Link className="button small-button" href="/settings/account">帳號管理</Link>
              <button type="button" className="button small-button" onClick={reload} disabled={profiles.checking}>重新整理</button>
            </div>
          </>
        ) : (
          <>
            <strong>無法取得搜尋 Profile</strong>
            <p className="small muted">{profiles.error.message}</p>
            <div className="button-row" style={{ marginTop: 8 }}>
              <button type="button" className="button small-button primary" onClick={reload} disabled={profiles.checking}>重試</button>
              <Link className="button small-button" href="/system">系統狀態</Link>
            </div>
          </>
        )}
      </div>
    )}
    {page && !rows.length && (
      <div className="panel panel-body" role="status" data-testid="search-empty-profiles">
        <strong>{next || trail.length > 0 ? '本頁沒有可選的已啟用搜尋 Profile' : '目前沒有已啟用的搜尋 Profile'}</strong>
        <p className="small muted">
          {next || trail.length > 0
            ? '請使用上方「上一頁／下一頁」切換頁面檢視其他 Profile。'
            : <>需先建立並啟用一個 <code>search</code> 契約的 AI Profile，才能使用 Core 語意搜尋與重排。</>}
        </p>
        <div className="button-row" style={{ marginTop: 8 }}>
          {!next && trail.length === 0 && (
            personalSession
              ? <Link className="button primary small-button" href="/ai-providers/profiles/new?contract=search">建立搜尋 Profile</Link>
              : <Link className="button small-button" href="/settings/account">帳號與權限</Link>
          )}
          <Link className="button small-button" href="/settings/account#personal-search-profile">管理個人預設</Link>
          <button type="button" className="button small-button" onClick={reload} disabled={profiles.checking}>重新整理</button>
        </div>
      </div>
    )}
    {(preference.phase === 'error' || preference.data?.state === 'stale' || preference.data?.state === 'unavailable') &&
      <Notice>個人預設目前無法使用，請手動選擇有效版本。</Notice>}
    {pin && page && !saved && !selected && <Notice>本頁沒有與個人預設相符的版本，請換頁或重新選擇。</Notice>}
    {selected && !plan && <p role="status">{revision.checking ? '正在確認搜尋設定…' :
      '無法確認此版本的查詢設定或模型綁定，請重新整理或檢查 Profile。'}</p>}
    {plan && <SearchForm key={plan.resource + '/' + plan.revision} coreRegistry={coreRegistry} plan={plan} {...preview} />}
  </section>;
}

// Remount on every version or identity change. Never reuse a previous query's approval or results.
function SearchForm({ coreRegistry, plan, library, ratingDisplay, seed }: PreviewProps & { coreRegistry: CoreRegistryAPI; plan: SearchPlan }) {
  const [draft, setDraft] = useState(() => seed?editSearchDraft(initialSearchDraft(plan),{mode:'stored_vector',post:seed}):initialSearchDraft(plan));
  const [sourceReady,ready]=useState(false);
  const needsSource=draft.mode!=='text_query';
  const validSource=/^[1-9][0-9]{0,14}$/.test(draft.post.trim());
  const [epoch,bump]=useState(0);
  useEffect(()=>{
    const reset=()=>{ready(false);bump(i=>i+1);setDraft(prev=>editSearchDraft(prev,{}));};
    window.addEventListener('focus',reset);
    return ()=>window.removeEventListener('focus',reset);
  },[]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CoreSearchResponse | null>(null);
  const [lastQuerySummary, setLastQuerySummary] = useState<string | null>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, [coreRegistry]);

  function edit(change: Partial<Omit<SearchDraft, 'textApproved' | 'imageApproved' | 'rerankApproved'>>) {
    if(change.post!==undefined||change.mode!==undefined){ready(false);bump(i=>i+1);}
    setDraft(prev => editSearchDraft(prev, change));
    setError(null);
  }

  async function runSearch() {
    if (pending.current || !coreRegistry.runCoreSearch) return;
    if(needsSource&&(!validSource||!sourceReady||!library))return;
    const payload = searchRequest(plan, draft);
    if (typeof payload === 'string') { setError(payload); return; }
    const summary = draft.mode === 'text_query'
      ? `文字：「${draft.query.trim().slice(0, 60)}」`
      : `${draft.mode === 'image_query' ? '以圖推論' : '已儲存向量'}：Post #${draft.post.trim()}`;
    const ctrl = new AbortController();
    pending.current = ctrl;
    setBusy(true);
    setError(null);
    setDraft(prev => editSearchDraft(prev, {}));
    try {
      if(needsSource&&library){
        const post=await library.getPost({instanceId:'core',postId:draft.post.trim()},{signal:ctrl.signal});
        if(pending.current!==ctrl)return;
        if(post.ref.postId!==draft.post.trim()||post.status==='deleted'||concealContentRating(post.nsfw,ratingDisplay,post.rating)){
          ready(false);bump(i=>i+1);setError('來源圖片已變更，請重新選擇。');return;
        }
      }
      const res = await coreRegistry.runCoreSearch(payload, { signal: ctrl.signal });
      if (pending.current === ctrl) {
        setResult(res);
        setLastQuerySummary(summary);
      }
    } catch (e) {
      if (pending.current === ctrl){setError(safeError(e).message);if(needsSource){ready(false);bump(i=>i+1);}}
    } finally {
      if (pending.current === ctrl) { pending.current = null; setBusy(false); }
    }
  }

  const returnMax = Math.max(1, Math.min(plan.returns, Number(draft.topK) || 1, Number(draft.candidates) || 1));
  const approvalPending = (draft.mode === 'image_query' && !draft.imageApproved) || (draft.mode === 'text_query' && !draft.textApproved) || (draft.rerank && !draft.rerankApproved);
  return <>
    <form onSubmit={e => { e.preventDefault(); void runSearch(); }}>
      <p className="muted small">向量表示 <code>{plan.representation}</code> · 僅顯示此帳號有權讀取的圖片。</p>
      <div className="search-fields">
        <label>檢索方式
          <select value={draft.mode} disabled={busy} onChange={e => edit({ mode: e.target.value === 'text_query' ? 'text_query' : e.target.value === 'image_query' ? 'image_query' : 'stored_vector' })}>
            <option value="text_query" disabled={!plan.text}>文字語意搜尋{!plan.text && '（此版本未開放）'}</option>
            <option value="stored_vector">依已儲存向量搜尋</option>
            <option value="image_query" disabled={!plan.image}>圖片重新推論{!plan.image && '（此版本未開放）'}</option>
          </select>
        </label>
        <label>Top K（1–100）
          <input type="number" required min={1} max={100} value={draft.topK} disabled={busy} onChange={e => {
            const topK = e.target.value;
            edit({ topK, ...(Number(topK) > 0 && Number(topK) < Number(draft.returns) ? { returns: topK } : {}) });
          }} />
        </label>
      </div>
      {draft.mode === 'text_query' ? (
        <label className="search-query-label">查詢文字
          <textarea rows={2} required maxLength={4096} value={draft.query} disabled={busy} placeholder="輸入想尋找的畫面描述…" onChange={e => edit({ query: e.target.value })} />
        </label>
      ) : (
        <label className="search-query-label">來源 Core Post ID
          <input type="text" required inputMode="numeric" value={draft.post} disabled={busy} placeholder="例如 42" onChange={e => edit({ post: e.target.value })} />
        </label>
      )}

      {needsSource&&validSource&&library&&<CheckedPreview api={library} id={draft.post.trim()} key={draft.post+':'+epoch} mode={ratingDisplay} onReady={ready}/>}
      <div className="search-fields">
        <label className="checkbox-label">
          <input type="checkbox" checked={draft.rerank} disabled={busy || plan.rerank !== 'optional'} onChange={e => edit({ rerank: e.target.checked })} />
          重排{plan.rerank === 'required' ? '（此版本要求）' : plan.rerank === 'disabled' ? '（此版本未開放）' : '（可選）'}
        </label>
        {draft.rerank && <>
          <label>候選數（最多 {plan.candidates}）
            <input type="number" required min={1} max={plan.candidates} value={draft.candidates} disabled={busy} onChange={e => {
              const candidates = e.target.value;
              edit({ candidates, ...(Number(candidates) > 0 && Number(candidates) < Number(draft.returns) ? { returns: candidates } : {}) });
            }} />
          </label>
          <label>回傳筆數（最多 {returnMax}）
            <input type="number" required min={1} max={returnMax} value={draft.returns} disabled={busy} onChange={e => edit({ returns: e.target.value })} />
          </label>
          <label>重排失敗時
            <select value={draft.policy} disabled={busy || plan.rerank === 'required'} onChange={e => edit({ policy: e.target.value === 'optional' ? 'optional' : 'required' })}>
              <option value="optional">保留向量排序</option>
              <option value="required">停止並回報錯誤</option>
            </select>
          </label>
        </>}
      </div>
      {draft.mode === 'image_query' && <label className="checkbox-label">
        <input type="checkbox" disabled={busy} checked={draft.imageApproved} onChange={e => setDraft({ ...draft, imageApproved: e.target.checked })} />
        同意本次將圖片縮圖傳送給向量模型重新推論，可能產生費用。限本人已在圖片詳情連結並授權外傳的 JPEG 或 PNG，模型須支援圖片輸入。
      </label>}
      {draft.mode === 'text_query' && <label className="checkbox-label">
        <input type="checkbox" disabled={busy} checked={draft.textApproved} onChange={e => setDraft({ ...draft, textApproved: e.target.checked })} />
        同意本次將查詢文字傳送給向量模型服務，可能產生費用。
      </label>}
      {draft.rerank && <label className="checkbox-label">
        <input type="checkbox" disabled={busy} checked={draft.rerankApproved} onChange={e => setDraft({ ...draft, rerankApproved: e.target.checked })} />
        同意本次將{draft.mode === 'text_query' ? '查詢文字' : '來源圖片標籤及分級'}與候選圖片的標籤、分級、摘要或圖片 ID 傳送給重排服務，可能產生費用。
      </label>}
      <div className="button-row">
        <button type="submit" className="button primary" disabled={busy || approvalPending || (needsSource&&!sourceReady)}>
          <Icon name="search" />{busy ? '搜尋中…' : '執行 Core 搜尋'}
        </button>
      </div>
    </form>

    {error && <p role="alert" className="search-warning search-message" style={{ marginTop: 12 }}>{error}</p>}

    {result && <div style={{ marginTop: 16 }}>
      {lastQuerySummary && <p className="small"><strong>目前顯示結果的查詢條件：</strong>{lastQuerySummary}（修改上方草稿不會改變下方結果，需重新送出才更新）</p>}
      <p className="small muted">
        Profile #{result.profileResourceId} (rev #{result.profileRevisionId}) · 模式 <code>{result.mode}</code> · 表示 <code>{result.representation}</code> · 共 {result.hits.length} 筆（掃描 {result.stages.candidatesScanned} / 授權 {result.stages.candidatesAuthorized}）
        {!result.vectorSpaceCompatible && ' · 向量空間不相容'}
        {!result.complete && ' · 結果為有界截斷'}
        {result.rerankApplied && ' · 已套用 Rerank'}
        {result.rerankFallback && ` · Rerank 已降級回向量排序（${result.stages.rerankFailureCode ?? 'optional fallback'}）`}
      </p>
      {result.hits.length === 0 ? (
        <Notice>找不到符合條件且您有權檢視的圖片。</Notice>
      ) : (
        <ul className="search-core-results" style={{ display: 'grid', gap: 8, marginTop: 10 }}>
          {result.hits.map((hit,index) => (
            <li key={`${hit.postId}-${hit.rank}`} className="panel panel-body" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              {library&&index<10&&<CheckedPreview key={epoch} api={library} id={String(hit.postId)} mode={ratingDisplay}/>}
              <div>
                <strong>#{hit.rank} · Post #{hit.postId}</strong>
                <div className="small muted">
                  Producer Profile #{hit.producerProfileResourceId} (rev #{hit.producerProfileRevisionId})
                  {` · distance ${hit.retrievalDistance.toFixed(4)}`}
                  {hit.rerankScore !== null ? ` · rerank ${hit.rerankScore.toFixed(4)}` : ''}
                </div>
              </div>
              <Link className="button small-button" href={`/posts/core/${hit.postId}`}>開啟圖片</Link>
            </li>
          ))}
        </ul>
      )}
    </div>}
  </>;
}
