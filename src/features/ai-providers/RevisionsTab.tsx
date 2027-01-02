import { ImpactNotice } from './ImpactNotice.tsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../../shared/ui/Icon.tsx';
import { computeDiff } from '../../shared/config-editor/state.ts';
import type { CoreRegistryAPI, CoreResource, CoreRevisionSummary } from '../core-registry/index.ts';
import { errorMessage, formatShortTime } from './types.ts';

export function RevisionsTab({
  api,
  resource,
  activeSettings,
  currentDraftSettings,
  dirty,
  blocked,
  onLoadRevision,
  onResourceUpdated,
  onArchived,
  onToast,
  canPauseHistorical = false,
  pauseBusy = false,
  onPauseHistorical,
}: {
  api: CoreRegistryAPI;
  resource: CoreResource;
  activeSettings: Record<string, unknown> | null;
  currentDraftSettings: Record<string, unknown>;
  dirty: boolean;
  blocked: boolean;
  onLoadRevision: (revisionId: number) => void;
  onResourceUpdated: (next: CoreResource) => void;
  onArchived: (next: CoreResource) => void;
  onToast: (msg: string) => void;
  canPauseHistorical?: boolean;
  pauseBusy?: boolean;
  onPauseHistorical?: (() => void) | undefined;
}) {
  const [items, setItems] = useState<CoreRevisionSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyRevId, setBusyRevId] = useState<number | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiveConfirmName, setArchiveConfirmName] = useState('');
  const [archiving, setArchiving] = useState(false);
  const archiveDialogRef = useRef<HTMLDialogElement>(null);

  const loadRevisions = useCallback(async (after?: string, append = false, signal?: AbortSignal) => {
    if (!append) setLoading(true);
    setError(null);
    try {
      const res = await api.listRevisions(
        resource.id,
        { order: 'desc', ...(after ? { after } : {}) },
        signal ? { signal } : undefined,
      );
      setItems(prev => (append ? [...prev, ...res.items] : [...res.items]));
      setNextCursor(res.next);
    } catch (err) {
      if (err && typeof err === 'object' && 'name' in err && (err as { name: unknown }).name === 'AbortError') return;
      setError(errorMessage(err, '無法載入歷史修訂。'));
    } finally {
      setLoading(false);
    }
  }, [api, resource.id]);

  useEffect(() => {
    const ac = new AbortController();
    void loadRevisions(undefined, false, ac.signal);
    return () => ac.abort();
  }, [loadRevisions, resource.generation]);

  useEffect(() => {
    const dlg = archiveDialogRef.current;
    if (!dlg) return;
    if (archiveOpen && !dlg.open) dlg.showModal();
    if (!archiveOpen && dlg.open) dlg.close();
  }, [archiveOpen]);

  const handleActivate = async (revisionId: number) => {
    if (dirty || blocked || busyRevId !== null) return;
    setBusyRevId(revisionId);
    setActionError(null);
    try {
      const updated = await api.activateRevision(resource.id, {
        generation: resource.generation,
        revision_id: revisionId,
      });
      onResourceUpdated(updated);
      onToast(`已啟用修訂 #${revisionId}。`);
    } catch (err) {
      setActionError(errorMessage(err, `啟用修訂 #${revisionId} 失敗，請確認權限、相依修訂與憑證狀態。`));
    } finally {
      setBusyRevId(null);
    }
  };

  const handleArchive = async () => {
    if (dirty || blocked || archiveConfirmName.trim() !== resource.name) return;
    setArchiving(true);
    setActionError(null);
    try {
      const archived = await api.archiveResource(resource.id, { generation: resource.generation });
      setArchiveOpen(false);
      onArchived(archived);
    } catch (err) {
      setArchiveOpen(false);
      setActionError(errorMessage(err, '封存失敗，請確認 delete 權限或重新載入最新狀態。'));
    } finally {
      setArchiving(false);
    }
  };

  const [selectedRevId, setSelectedRevId] = useState<number | null>(null);
  const [selectedRevDetail, setSelectedRevDetail] = useState<{
    id: number;
    settings: Record<string, unknown>;
    dependencyId: number | null;
    bindings: readonly Readonly<Record<string, unknown>>[];
  } | null>(null);
  const [activeRevDetail, setActiveRevDetail] = useState<{
    id: number;
    settings: Record<string, unknown>;
    dependencyId: number | null;
    bindings: readonly Readonly<Record<string, unknown>>[];
  } | null>(null);
  const [compareLoading, setCompareLoading] = useState(false);

  const selectRevisionForCompare = async (revId: number) => {
    setSelectedRevId(revId);
    setCompareLoading(true);
    try {
      const target = await api.getRevision(resource.id, revId, { view: 'editor' })
        .catch(() => api.getRevision(resource.id, revId));
      setSelectedRevDetail({
        id: target.id,
        settings: { ...target.settings },
        dependencyId: target.dependencyId,
        bindings: target.bindings,
      });
      if (resource.activeRevisionId !== null && activeRevDetail?.id !== resource.activeRevisionId) {
        const active = await api.getRevision(resource.id, resource.activeRevisionId, { view: 'editor' })
          .catch(() => api.getRevision(resource.id, resource.activeRevisionId!));
        setActiveRevDetail({
          id: active.id,
          settings: { ...active.settings },
          dependencyId: active.dependencyId,
          bindings: active.bindings,
        });
      }
    } catch {
      setSelectedRevDetail(null);
    } finally {
      setCompareLoading(false);
    }
  };

  const diffLines = (() => {
    if (selectedRevDetail && activeRevDetail) {
      const lines = [...computeDiff(activeRevDetail.settings, selectedRevDetail.settings)];
      if (activeRevDetail.dependencyId !== selectedRevDetail.dependencyId) {
        lines.push(`dependency_id: ${activeRevDetail.dependencyId ?? 'null'} → ${selectedRevDetail.dependencyId ?? 'null'}`);
      }
      const bA = JSON.stringify(activeRevDetail.bindings);
      const bB = JSON.stringify(selectedRevDetail.bindings);
      if (bA !== bB) {
        lines.push(`bindings: ${activeRevDetail.bindings.length} 筆 → ${selectedRevDetail.bindings.length} 筆`);
        lines.push(`- ${bA}`);
        lines.push(`+ ${bB}`);
      }
      return lines;
    }
    return activeSettings ? computeDiff(activeSettings, currentDraftSettings) : [];
  })();

  return (
    <div className="ai-panel-enter">
      <section className="ai-section">
        <div className="ai-section-title">
          <h3>Revision history</h3>
          <p>儲存草稿會建立新修訂。「儲存並啟用」會先儲存再啟用，啟用失敗時仍保留草稿。</p>
        </div>

        {dirty && (
          <div className="ai-callout warning">
            <Icon name="alert" />
            <div>目前表單有尚未儲存的變更。請先儲存草稿或取消變更，再進行修訂啟用。</div>
          </div>
        )}
        {actionError && (
          <div className="ai-callout error" role="alert">
            <Icon name="alert" />
            <div>{actionError}</div>
          </div>
        )}

        {loading ? (
          <div aria-busy="true">
            <div className="ai-skeleton" style={{ height: 44, marginBottom: 8 }} />
            <div className="ai-skeleton" style={{ height: 44 }} />
          </div>
        ) : error ? (
          <div className="ai-callout error" role="alert">
            <Icon name="alert" />
            <div className="ai-grow">{error}</div>
            <button type="button" className="button small-button" onClick={() => void loadRevisions()}>重試</button>
          </div>
        ) : items.length === 0 ? (
          <p className="small muted">尚無修訂紀錄。</p>
        ) : (
          <>
            {items
              .slice()
              .sort((a, b) => b.id - a.id)
              .map(rev => {
                const isActive = rev.id === resource.activeRevisionId;
                const isSelected = selectedRevId === rev.id;
                return (
                  <div key={rev.id} className={`ai-list-row${isSelected ? ' selected' : ''}`}>
                    <div className="ai-rev-badge">#{rev.id}</div>
                    <div className="ai-grow">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <strong>Revision #{rev.id}</strong>
                        {isActive ? (
                          <span className="ai-chip active">Active</span>
                        ) : (
                          <span className="ai-chip draft">Draft / History</span>
                        )}
                      </div>
                      <div className="small muted">{formatShortTime(rev.createdAt)}</div>
                    </div>
                    <div className="ai-row-actions">
                      {!isActive && resource.state !== 'archived' && (
                        <button
                          type="button"
                          className="button small-button"
                          aria-pressed={isSelected}
                          onClick={() => void selectRevisionForCompare(rev.id)}
                        >
                          {isSelected ? '已選取比對' : '選取比對'}
                        </button>
                      )}
                      <button
                        type="button"
                        className="button small-button"
                        disabled={dirty || blocked || busyRevId !== null}
                        onClick={() => onLoadRevision(rev.id)}
                      >
                        載入編輯
                      </button>
                    </div>
                  </div>
                );
              })}

            {nextCursor && (
              <div style={{ marginTop: 12 }}>
                <button type="button" className="button small-button" onClick={() => void loadRevisions(nextCursor, true)}>
                  載入更多修訂
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {selectedRevId !== null && selectedRevId !== resource.activeRevisionId && resource.state !== 'archived' && (
        <section className="ai-section">
          <div className="ai-section-header">
            <div>
              <h3>目標修訂 #{selectedRevId}（{resource.activeRevisionId ? `從 #${resource.activeRevisionId} 切換` : '首次啟用'}）</h3>
              <p className="small muted">確認下方差異（含設定、相依與模型綁定，不含機密）後再執行啟用。</p>
            </div>
            <button
              type="button"
              className="button small-button primary"
              disabled={dirty || blocked || busyRevId !== null || compareLoading}
              onClick={() => void handleActivate(selectedRevId)}
            >
              {busyRevId === selectedRevId ? '啟用中…' : `啟用修訂 #${selectedRevId}`}
            </button>
          </div>
          {compareLoading ? (
            <p className="small muted">正在讀取差異…</p>
          ) : diffLines.length > 0 ? (
            <pre className="ai-diff-box">{diffLines.join('\n')}</pre>
          ) : (
            <p className="small muted">設定與綁定內容與目前啟用修訂相同。</p>
          )}
        </section>
      )}

      {selectedRevId === null && diffLines.length > 0 && (
        <section className="ai-section">
          <div className="ai-section-title">
            <h3>與目前啟用修訂的差異（不含機密）</h3>
          </div>
          <pre className="ai-diff-box">{diffLines.join('\n')}</pre>
        </section>
      )}

      {resource.state === 'draft' && !resource.paused && resource.generation > 0 && canPauseHistorical && onPauseHistorical && (
        <section className="ai-section">
          <div className="ai-section-header">
            <div>
              <h3>封鎖歷史修訂執行</h3>
              <p>此資源目前為草稿（沒有啟用版本）；若先前修訂仍被其他資源引用，暫停會阻擋那些歷史修訂的新執行授權。</p>
            </div>
            <button
              type="button"
              className="button small-button"
              disabled={dirty || blocked || pauseBusy || busyRevId !== null}
              onClick={onPauseHistorical}
            >
              {pauseBusy ? '更新中…' : '暫停歷史修訂使用'}
            </button>
          </div>
        </section>
      )}

      {resource.state !== 'archived' && (
        <div className="ai-danger-zone">
          <div>
            <strong>封存資源</strong>
            <p className="small muted">從使用中的資源清單移除並停止新的執行授權，但保留歷史紀錄。</p>
          </div>
          <button
            type="button"
            className="button small-button ai-btn-danger"
            disabled={dirty || blocked || busyRevId !== null}
            onClick={() => { setArchiveConfirmName(''); setActionError(null); setArchiveOpen(true); }}
          >
            封存資源
          </button>
        </div>
      )}

      <dialog
        ref={archiveDialogRef}
        className="ai-dialog"
        aria-labelledby="ai-archive-dialog-title"
        onClose={() => setArchiveOpen(false)}
        onClick={e => { if (e.target === e.currentTarget) setArchiveOpen(false); }}
      >
        <div className="ai-dialog-head">
          <h3 id="ai-archive-dialog-title">確認封存資源</h3>
          <button type="button" className="icon-button" aria-label="關閉" onClick={() => setArchiveOpen(false)}>
            <Icon name="close" />
          </button>
        </div>
        <div className="ai-dialog-body">
          <p className="small">
            此操作會封存「<strong>{resource.name}</strong>」並撤銷後續執行使用。請輸入資源名稱以確認：
          </p>
          <div className="ai-field">
            <label htmlFor="ai-archive-confirm-input">資源名稱</label>
            <input
              id="ai-archive-confirm-input"
              className="ai-input"
              type="text"
              value={archiveConfirmName}
              placeholder={resource.name}
              onChange={e => setArchiveConfirmName(e.target.value)}
            />
          </div>
          {actionError && <p className="ai-field-error" role="alert">{actionError}</p>}
        </div>
        <div className="ai-dialog-foot">
          <button type="button" className="button" onClick={() => setArchiveOpen(false)}>取消</button>
          {archiveOpen&&<ImpactNotice key={resource.id+':'+resource.generation} api={api} target={resource} disabled={dirty||blocked||archiving||archiveConfirmName.trim()!==resource.name} onConfirm={()=>void handleArchive()}/>}
        </div>
      </dialog>
    </div>
  );
}
