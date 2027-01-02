import { ImpactNotice } from './ImpactNotice.tsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from '../../shared/navigation.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import { EmptyState, Notice } from '../../shared/ui/common.tsx';
import type { CoreRegistryAPI, CoreResource } from '../core-registry/index.ts';
import { SectionTabs } from './OverviewView.tsx';
import { RuntimeStatusPanel } from './RuntimeStatusPanel.tsx';
import {
  KIND_META,
  SECTION_TO_KIND,
  aiProvidersDetailPath,
  aiProvidersListPath,
  aiProvidersNewPath,
  aiProvidersOverviewPath,
  errorMessage,
  type AIProvidersFilterState,
  type AIProvidersSection,
} from './types.ts';
import type React from 'react';

export function stateLabel(state: CoreResource['state']) {
  return state === 'active' ? '已啟用' : state === 'draft' ? '草稿，未啟用' : '已封存';
}

function StateChip({ state }: { state: CoreResource['state'] }) {
  return (
    <span className={`ai-chip ${state}`}>
      <span className="ai-chip-dot" aria-hidden="true" />
      {stateLabel(state)}
    </span>
  );
}

export { StateChip };

export function ResourceListView({
  api,
  section,
  initialQuery = '',
  initialState = '',
  onCountsChanged, writable=false,
}: {
  writable?:boolean;
  api: CoreRegistryAPI;
  section: AIProvidersSection;
  initialQuery?: string;
  initialState?: AIProvidersFilterState;
  onCountsChanged?: (() => void) | undefined;
}) {
  const navigate = useNavigate();
  const kind = SECTION_TO_KIND[section];
  const meta = KIND_META[kind];

  const [queryInput, setQueryInput] = useState(initialQuery);
  const [appliedQuery, setAppliedQuery] = useState(initialQuery);
  const [filterState, setFilterState] = useState<AIProvidersFilterState>(initialState);
  const [items, setItems] = useState<CoreResource[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<CoreResource | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const archiveDialogRef = useRef<HTMLDialogElement>(null);
  const listReqIdRef = useRef(0);
  const listAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setQueryInput(initialQuery);
    setAppliedQuery(initialQuery);
    setFilterState(initialState);
  }, [section, initialQuery, initialState]);

  const fetchList = useCallback(
    async (opts: { q: string; state: AIProvidersFilterState; after?: string; append?: boolean; signal?: AbortSignal }) => {
      const reqId = ++listReqIdRef.current;
      let effectiveSignal = opts.signal;
      if (!opts.append && !opts.signal) {
        listAbortRef.current?.abort();
        const ac = new AbortController();
        listAbortRef.current = ac;
        effectiveSignal = ac.signal;
      } else if (!effectiveSignal) {
        effectiveSignal = new AbortController().signal;
      }
      if (opts.append) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await api.listResources(
          {
            kind,
            ...(opts.state ? { state: opts.state } : {}),
            ...(opts.q.trim() ? { q: opts.q.trim() } : {}),
            ...(opts.after ? { after: opts.after } : {}),
          },
          { signal: effectiveSignal },
        );
        if (effectiveSignal.aborted || reqId !== listReqIdRef.current) return;
        if (opts.append) {
          setItems(prev => [...prev, ...res.items]);
        } else {
          setItems([...res.items]);
        }
        setNextCursor(res.next);
      } catch (err) {
        if (err && typeof err === 'object' && 'name' in err && (err as { name: unknown }).name === 'AbortError') {
          return;
        }
        if (effectiveSignal.aborted || reqId !== listReqIdRef.current) return;
        setError(errorMessage(err, `無法載入 ${meta.plural} 清單。`));
      } finally {
        if (reqId === listReqIdRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [api, kind, meta.plural],
  );

  useEffect(() => {
    const ac = new AbortController();
    listAbortRef.current = ac;
    void fetchList({ q: appliedQuery, state: filterState, signal: ac.signal });
    return () => {
      ac.abort();
      listReqIdRef.current += 1;
    };
  }, [fetchList, appliedQuery, filterState]);

  useEffect(() => {
    const dlg = archiveDialogRef.current;
    if (!dlg) return;
    if (archiveTarget && !dlg.open) dlg.showModal();
    if (!archiveTarget && dlg.open) dlg.close();
  }, [archiveTarget]);

  const applyFilterUrl = (nextQ: string, nextState: AIProvidersFilterState) => {
    navigate(aiProvidersListPath(section, { q: nextQ, state: nextState }), true);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = queryInput.trim();
    setAppliedQuery(trimmed);
    applyFilterUrl(trimmed, filterState);
  };

  const handleStateChange = (nextState: AIProvidersFilterState) => {
    setFilterState(nextState);
    applyFilterUrl(appliedQuery, nextState);
  };

  const handleConfirmArchive = async () => {
    if (!archiveTarget) return;
    setArchiving(true);
    setStatusMsg(null);
    try {
      const archived = await api.archiveResource(archiveTarget.id, { generation: archiveTarget.generation });
      setStatusMsg(`已封存「${archived.name}」。`);
      setArchiveTarget(null);
      onCountsChanged?.();
      await fetchList({ q: appliedQuery, state: filterState });
    } catch (err) {
      setStatusMsg(errorMessage(err, '封存失敗，請確認具備 delete 權限。'));
      setArchiveTarget(null);
    } finally {
      setArchiving(false);
    }
  };

  return (
    <div>
      <div className="ai-breadcrumbs" aria-label="導覽路徑">
        <Link href={aiProvidersOverviewPath()}>AI Providers</Link>
        <Icon name="chevron" />
        <strong>{meta.plural}</strong>
      </div>

      <div className="ai-heading">
        <div>
          <h1>AI Providers</h1>
          <p className="ai-sub">集中管理 AI 服務連線、模型與工作流程。</p>
        </div>
        {writable&&<div className="ai-heading-actions">
          <Link className="button primary" href={aiProvidersNewPath(section)}>
            <Icon name="plus" />
            新增 {meta.label}
          </Link>
        </div>}
      </div>

      <SectionTabs active={section} counts={{ [kind]: { loaded: items.length, hasMore: nextCursor !== null } }} />

      <div className="ai-panel-enter" key={section}>
      <div className="ai-section-header">
        <div>
          <h2>{meta.plural}</h2>
          <p>{meta.description}</p>
        </div>
      </div>

      {statusMsg && <Notice>{statusMsg}</Notice>}

      <div className="ai-toolbar">
        <form className="ai-search" onSubmit={handleSearchSubmit} role="search">
          <Icon name="search" />
          <label className="sr-only" htmlFor="ai-list-search">搜尋 {meta.plural}</label>
          <input
            id="ai-list-search"
            className="ai-input"
            type="search"
            maxLength={120}
            value={queryInput}
            placeholder={`搜尋 ${meta.plural}…`}
            onChange={e => setQueryInput(e.target.value)}
          />
        </form>
        <label className="sr-only" htmlFor="ai-list-state">狀態篩選</label>
        <select
          id="ai-list-state"
          className="ai-select compact"
          value={filterState}
          onChange={e => handleStateChange(e.target.value as AIProvidersFilterState)}
        >
          <option value="">所有狀態</option>
          <option value="active">已啟用</option>
          <option value="draft">草稿</option>
          <option value="archived">已封存</option>
        </select>
        <div className="ai-grow" />
        <button
          type="button"
          className="button small-button"
          disabled={loading}
          onClick={() => void fetchList({ q: appliedQuery, state: filterState })}
        >
          <Icon name="refresh" />
          重新整理
        </button>
      </div>

      <div className="ai-card ai-table-wrap">
        {loading ? (
          <div aria-busy="true" aria-label="載入資源清單">
            {[0, 1, 2].map(i => (
              <div key={i} className="ai-skeleton-row">
                <div className="ai-skeleton" style={{ width: 34, height: 34, borderRadius: 8 }} />
                <div className="ai-skeleton" style={{ flex: 1, maxWidth: 240 }} />
                <div className="ai-skeleton" style={{ width: 70 }} />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="ai-card-pad">
            <div className="ai-callout error" role="alert">
              <Icon name="alert" />
              <div className="ai-grow">{error}</div>
              <button
                type="button"
                className="button small-button"
                onClick={() => void fetchList({ q: appliedQuery, state: filterState })}
              >
                重試
              </button>
            </div>
          </div>
        ) : items.length === 0 ? (
          <div className="ai-card-pad">
            <EmptyState
              title={appliedQuery || filterState ? `沒有符合條件的 ${meta.plural}` : `尚未建立 ${meta.label}`}
              description={
                appliedQuery || filterState
                  ? '請嘗試調整搜尋關鍵字或狀態篩選。'
                  : `${meta.description} 您可以直接新增並填寫設定。`
              }
            />
            {writable&&!appliedQuery && !filterState && (
              <div style={{ display: 'flex', justifyContent: 'center', marginTop: 12 }}>
                <Link className="button primary small-button" href={aiProvidersNewPath(section)}>
                  <Icon name="plus" />
                  新增 {meta.label}
                </Link>
              </div>
            )}
          </div>
        ) : (
          <table className="ai-table">
            <thead>
              <tr>
                <th>名稱</th>
                <th>設定狀態</th>
                <th>執行狀態</th>
                <th>啟用版本</th>
                <th>變更序號</th>
                {kind === 'connection' && <th>憑證狀態</th>}
                <th style={{ textAlign: 'right' }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map(item => (
                <tr
                  key={item.id}
                  tabIndex={0}
                  onClick={() => navigate(aiProvidersDetailPath(section, item.id))}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      navigate(aiProvidersDetailPath(section, item.id));
                    }
                  }}
                >
                  <td>
                    <div className="ai-table-name">
                      <span className="ai-resource-icon sm">
                        <Icon name={meta.icon} />
                      </span>
                      <div>
                        <strong>{item.name}</strong>
                        <small>{meta.label} · #{item.id}</small>
                      </div>
                    </div>
                  </td>
                  <td data-label="設定狀態"><StateChip state={item.state} />{item.paused&&<p className="small muted">已暫停新工作</p>}</td>
                  <td data-label="執行狀態" onClick={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
                    {item.kind === 'strategy'
                      ? <span className="small muted">不適用（沿用所屬 Profile 狀態）</span>
                      : <RuntimeStatusPanel key={item.id+':'+item.activeRevisionId+':'+item.state} api={api} resource={item} compact/>}
                  </td>
                  <td data-label="啟用版本" className="muted">{item.activeRevisionId !== null ? `#${item.activeRevisionId}` : '—'}</td>
                  <td data-label="變更序號" className="muted">第 {item.generation} 版設定</td>
                  {kind === 'connection' && (
                    <td data-label="憑證狀態" className="muted small">
                      {item.credentialRef ? '已配發參照，請於詳情確認版本' : '無憑證（HTTP）'}
                    </td>
                  )}
                  <td onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
                    <div className="ai-row-actions">
                      <Link className="button small-button" href={aiProvidersDetailPath(section, item.id)}>
                        開啟
                      </Link>
                      {writable&&item.state !== 'archived' && (
                        <button
                          type="button"
                          className="button small-button ai-btn-danger"
                          onClick={() => setArchiveTarget(item)}
                        >
                          封存
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {nextCursor && (
        <div style={{ display: 'flex', justifyContent: 'center', marginTop: 16 }}>
          <button
            type="button"
            className="button"
            disabled={loadingMore}
            onClick={() => void fetchList({ q: appliedQuery, state: filterState, after: nextCursor, append: true })}
          >
            {loadingMore ? '載入中…' : '載入更多'}
          </button>
        </div>
      )}
      </div>

      <dialog
        ref={archiveDialogRef}
        className="ai-dialog"
        aria-labelledby="ai-list-archive-title"
        onClose={() => setArchiveTarget(null)}
        onClick={e => { if (e.target === e.currentTarget) setArchiveTarget(null); }}
      >
        <div className="ai-dialog-head">
          <h3 id="ai-list-archive-title">封存 {meta.label}</h3>
          <button type="button" className="icon-button" aria-label="關閉" onClick={() => setArchiveTarget(null)}>
            <Icon name="close" />
          </button>
        </div>
        <div className="ai-dialog-body">
          <p className="small">
            確定要封存「<strong>{archiveTarget?.name}</strong>」嗎？封存後會從使用中的清單移除，並停止新的執行授權，但保留歷史修訂紀錄。
          </p>
        </div>
        <div className="ai-dialog-foot">
          <button type="button" className="button" onClick={() => setArchiveTarget(null)}>取消</button>
          {archiveTarget&&<ImpactNotice key={archiveTarget.id+':'+archiveTarget.generation} api={api} target={archiveTarget} disabled={archiving} onConfirm={()=>void handleConfirmArchive()}/>}
        </div>
      </dialog>
    </div>
  );
}
