import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../../shared/ui/Icon.tsx';
import type {
  CoreEffectivePermissions,
  CoreGrantEntry,
  CorePermission,
  CorePermissionsList,
  CorePrincipal,
  CoreRegistryAPI,
  CoreResource,
} from '../core-registry/index.ts';
import { errorMessage } from './types.ts';

const ALL_PERMS: readonly CorePermission[] = ['view', 'use', 'edit', 'delete', 'share', 'manage'];

function presetLabel(perms: readonly CorePermission[]): string {
  const s = new Set(perms);
  if (s.size === 1 && s.has('view')) return 'Can view';
  if (s.size === 2 && s.has('view') && s.has('use')) return 'Can use';
  if (s.size === 3 && s.has('view') && s.has('use') && s.has('edit')) return 'Can edit';
  return `Custom (${perms.join(', ')})`;
}

export function PermissionsTab({
  api,
  resource,
  onResourceUpdated,
  onToast,
}: {
  api: CoreRegistryAPI;
  resource: CoreResource;
  onResourceUpdated: (next: CoreResource) => void;
  onToast: (msg: string) => void;
}) {
  const [permList, setPermList] = useState<CorePermissionsList | null>(null);
  const [items, setItems] = useState<CoreGrantEntry[]>([]);
  const [effective, setEffective] = useState<CoreEffectivePermissions | null>(null);
  const [loading, setLoading] = useState(true);
  const [permError, setPermError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [shareOpen, setShareOpen] = useState(false);
  const [principalQuery, setPrincipalQuery] = useState('');
  const [principalResults, setPrincipalResults] = useState<readonly CorePrincipal[]>([]);
  const [selectedPrincipal, setSelectedPrincipal] = useState<CorePrincipal | null>(null);
  const [selectedPerms, setSelectedPerms] = useState<readonly CorePermission[]>(['view', 'use']);
  const [searching, setSearching] = useState(false);

  const shareDialogRef = useRef<HTMLDialogElement>(null);

  const loadData = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setPermError(null);
    try {
      const eff = await api.getEffectivePermissions(resource.id, undefined, signal ? { signal } : undefined);
      setEffective(eff);
      try {
        const list = await api.getPermissions(resource.id, undefined, signal ? { signal } : undefined);
        setPermList(list);
        setItems([...list.items]);
      } catch (err) {
        // Non-managers cannot list all grants; keep effective access visible.
        setPermList(null);
        setItems([]);
        const st = err && typeof err === 'object' && 'status' in err ? Number((err as { status: unknown }).status) : null;
        if (st !== 403 && st !== 404) {
          setPermError(errorMessage(err, '無法載入權限清單。'));
        }
      }
    } catch (err) {
      if (err && typeof err === 'object' && 'name' in err && (err as { name: unknown }).name === 'AbortError') return;
      setPermError(errorMessage(err, '無法載入有效權限。'));
    } finally {
      setLoading(false);
    }
  }, [api, resource.id]);

  useEffect(() => {
    const ac = new AbortController();
    void loadData(ac.signal);
    return () => ac.abort();
  }, [loadData]);

  useEffect(() => {
    const dlg = shareDialogRef.current;
    if (!dlg) return;
    if (shareOpen && !dlg.open) dlg.showModal();
    if (!shareOpen && dlg.open) dlg.close();
  }, [shareOpen]);

  useEffect(() => {
    if (!shareOpen) return;
    const ac = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await api.searchPrincipals(
          principalQuery.trim() ? { q: principalQuery.trim() } : {},
          { signal: ac.signal },
        );
        setPrincipalResults(res);
      } catch {
        setPrincipalResults([]);
      } finally {
        setSearching(false);
      }
    }, 180);
    return () => {
      window.clearTimeout(timer);
      ac.abort();
    };
  }, [api, shareOpen, principalQuery]);

  const canShare = Boolean(effective?.effectivePermissions.includes('share') || effective?.isOwner);

  const groupedGrants = (() => {
    const map = new Map<string, { principalType: 'user' | 'group'; principalId: number; principalName: string | null; permissions: CorePermission[] }>();
    for (const g of items) {
      const key = `${g.principalType}:${g.principalId}`;
      const existing = map.get(key);
      if (existing) {
        if (!existing.permissions.includes(g.permission)) existing.permissions.push(g.permission);
      } else {
        map.set(key, {
          principalType: g.principalType,
          principalId: g.principalId,
          principalName: g.principalName,
          permissions: [g.permission],
        });
      }
    }
    return [...map.values()];
  })();

  const handleLoadMore = async () => {
    if (!permList?.next) return;
    try {
      const more = await api.getPermissions(resource.id, { after: permList.next });
      setPermList(more);
      setItems(prev => [...prev, ...more.items]);
    } catch (err) {
      setActionError(errorMessage(err, '無法載入更多權限。'));
    }
  };

  const handleGrantSubmit = async () => {
    if (!selectedPrincipal || selectedPerms.length === 0) return;
    setBusy(true);
    setActionError(null);
    try {
      const updated = await api.patchPermissions(resource.id, {
        generation: resource.generation,
        ops: selectedPerms.map(permission => ({
          action: 'grant' as const,
          permission,
          ...(selectedPrincipal.type === 'user' ? { user_id: selectedPrincipal.id } : { group_id: selectedPrincipal.id }),
        })),
      });
      onResourceUpdated(updated);
      setShareOpen(false);
      setSelectedPrincipal(null);
      setPrincipalQuery('');
      onToast(`已更新「${selectedPrincipal.name}」的權限。`);
      await loadData();
    } catch (err) {
      setActionError(errorMessage(err, '更新授權失敗。'));
    } finally {
      setBusy(false);
    }
  };

  const handleRevokePrincipal = async (principal: { principalType: 'user' | 'group'; principalId: number; principalName: string | null; permissions: CorePermission[] }) => {
    setBusy(true);
    setActionError(null);
    try {
      const updated = await api.patchPermissions(resource.id, {
        generation: resource.generation,
        ops: principal.permissions.map(permission => ({
          action: 'revoke' as const,
          permission,
          ...(principal.principalType === 'user' ? { user_id: principal.principalId } : { group_id: principal.principalId }),
        })),
      });
      onResourceUpdated(updated);
      onToast(`已撤銷「${principal.principalName ?? `#${principal.principalId}`}」的授權。`);
      await loadData();
    } catch (err) {
      setActionError(errorMessage(err, '撤銷授權失敗。'));
    } finally {
      setBusy(false);
    }
  };

  const togglePerm = (perm: CorePermission) => {
    setSelectedPerms(prev => (prev.includes(perm) ? prev.filter(p => p !== perm) : [...prev, perm]));
  };

  if (loading) {
    return (
      <div className="ai-section" aria-busy="true">
        <div className="ai-skeleton" style={{ width: '40%', marginBottom: 12 }} />
        <div className="ai-skeleton" style={{ width: '100%', height: 48 }} />
      </div>
    );
  }

  return (
    <div className="ai-panel-enter">
      {permError && (
        <div className="ai-callout error" role="alert" style={{ marginTop: 18 }}>
          <Icon name="alert" />
          <div className="ai-grow">{permError}</div>
          <button type="button" className="button small-button" onClick={() => void loadData()}>重試</button>
        </div>
      )}
      {actionError && (
        <div className="ai-callout error" role="alert" style={{ marginTop: 18 }}>
          <Icon name="alert" />
          <div className="ai-grow">{actionError}</div>
        </div>
      )}

      <section className="ai-section">
        <div className="ai-section-header">
          <div>
            <h3>People & groups</h3>
            <p>使用者與群組可獨立取得授權；資源擁有者不可移除。</p>
          </div>
          {canShare && (
            <button type="button" className="button small-button primary" onClick={() => { setActionError(null); setShareOpen(true); }}>
              <Icon name="plus" />
              分享資源
            </button>
          )}
        </div>

        {permList ? (
          <>
            <div className="ai-list-row">
              <div className="ai-rev-badge" aria-hidden="true">O</div>
              <div className="ai-grow">
                <strong>{permList.ownerName ?? `Owner #${permList.ownerId}`}</strong>
                <div className="small muted">Resource owner（不可變更）</div>
              </div>
              <span className="ai-chip active">Owner</span>
            </div>

            {groupedGrants.length === 0 ? (
              <p className="small muted" style={{ padding: '14px 0' }}>尚未分享給其他使用者或群組。</p>
            ) : (
              groupedGrants.map(g => (
                <div key={`${g.principalType}:${g.principalId}`} className="ai-list-row">
                  <div className="ai-rev-badge" aria-hidden="true">
                    {g.principalType === 'group' ? 'G' : 'U'}
                  </div>
                  <div className="ai-grow">
                    <strong>{g.principalName ?? `${g.principalType} #${g.principalId}`}</strong>
                    <div className="small muted">
                      {g.principalType === 'group' ? 'Group' : 'User'} · {presetLabel(g.permissions)}
                    </div>
                  </div>
                  {canShare && (
                    <button
                      type="button"
                      className="button small-button ai-btn-danger"
                      disabled={busy}
                      onClick={() => void handleRevokePrincipal(g)}
                    >
                      撤銷
                    </button>
                  )}
                </div>
              ))
            )}

            {permList.next && (
              <div style={{ marginTop: 12 }}>
                <button type="button" className="button small-button" onClick={() => void handleLoadMore()}>
                  載入更多授權
                </button>
              </div>
            )}
          </>
        ) : (
          <p className="small muted">僅具備 manage 權限者可檢視完整共享清單。</p>
        )}
      </section>

      {effective && (
        <section className="ai-section">
          <div className="ai-section-title">
            <h3>Effective access（目前使用者）</h3>
            <p>顯示實際有效權限與來源（direct / group / owner）。</p>
          </div>
          <div className="ai-checkrow">
            {ALL_PERMS.map(perm => {
              const has = effective.effectivePermissions.includes(perm);
              const sources = effective.provenance[perm] ?? [];
              return (
                <span
                  key={perm}
                  className={`ai-chip ${has ? 'active' : ''}`}
                  title={has ? `來源：${sources.join(', ')}` : '未授權'}
                >
                  {perm}
                  {has && sources.length > 0 ? ` (${sources.join(', ')})` : ''}
                </span>
              );
            })}
          </div>

          <div style={{ marginTop: 18 }}>
            <h3 style={{ fontSize: 13, marginBottom: 8 }}>相依資源診斷</h3>
            {effective.dependencies.length === 0 ? (
              <p className="small muted">此資源無相依資源。</p>
            ) : (
              effective.dependencies.map((d, idx) => (
                <div key={idx} className="ai-list-row">
                  <div className="ai-grow small">
                    <strong>{d.visible ? (d.name ?? `${d.kind} #${d.resourceId ?? '?'}`) : `受限 ${d.kind} 資源`}</strong>
                    <div className="muted">
                      {d.visible && d.revisionId ? `Revision #${d.revisionId} · ` : ''}
                      {d.archived ? '已封存' : '未封存'}
                    </div>
                  </div>
                  <span className={`ai-chip ${d.targetCanUse ? 'active' : 'error'}`}>
                    {d.targetCanUse ? '可 use' : '缺少 use'}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      <dialog
        ref={shareDialogRef}
        className="ai-dialog"
        aria-labelledby="ai-share-title"
        onClose={() => setShareOpen(false)}
        onClick={e => { if (e.target === e.currentTarget) setShareOpen(false); }}
      >
        <div className="ai-dialog-head">
          <h3 id="ai-share-title">分享資源</h3>
          <button type="button" className="icon-button" aria-label="關閉" onClick={() => setShareOpen(false)}>
            <Icon name="close" />
          </button>
        </div>
        <div className="ai-dialog-body">
          <div className="ai-field">
            <label htmlFor="ai-share-search">搜尋使用者或群組</label>
            <input
              id="ai-share-search"
              className="ai-input"
              type="search"
              placeholder="輸入名稱關鍵字…"
              value={principalQuery}
              onChange={e => setPrincipalQuery(e.target.value)}
            />
          </div>

          <div className="ai-principal-list" aria-busy={searching}>
            {searching ? (
              <div className="small muted" style={{ padding: 12 }}>搜尋中…</div>
            ) : principalResults.length === 0 ? (
              <div className="small muted" style={{ padding: 12 }}>找不到符合的對象。</div>
            ) : (
              principalResults.map(p => (
                <button
                  key={`${p.type}:${p.id}`}
                  type="button"
                  className="ai-principal-item"
                  aria-pressed={selectedPrincipal?.type === p.type && selectedPrincipal?.id === p.id}
                  onClick={() => setSelectedPrincipal(p)}
                >
                  <span>
                    <strong>{p.name}</strong>
                    <span className="muted small" style={{ marginLeft: 8 }}>{p.type === 'group' ? 'Group' : 'User'}</span>
                  </span>
                  {selectedPrincipal?.type === p.type && selectedPrincipal?.id === p.id && <Icon name="check" />}
                </button>
              ))
            )}
          </div>

          <div className="ai-field">
            <label>快速權限預設</label>
            <div className="ai-checkrow">
              <button type="button" className="button small-button" onClick={() => setSelectedPerms(['view'])}>Can view</button>
              <button type="button" className="button small-button" onClick={() => setSelectedPerms(['view', 'use'])}>Can use</button>
              <button type="button" className="button small-button" onClick={() => setSelectedPerms(['view', 'use', 'edit'])}>Can edit</button>
            </div>
            <div className="ai-hint">Can view = view；Can use = view + use；Can edit = view + use + edit。</div>
          </div>

          <div className="ai-field">
            <label>精細權限（exact ACL）</label>
            <div className="ai-checkrow">
              {ALL_PERMS.map(perm => (
                <label key={perm} className="ai-check-pill">
                  <input
                    type="checkbox"
                    checked={selectedPerms.includes(perm)}
                    onChange={() => togglePerm(perm)}
                  />
                  {perm}
                </label>
              ))}
            </div>
          </div>

          {actionError && <p className="ai-field-error" role="alert">{actionError}</p>}
        </div>
        <div className="ai-dialog-foot">
          <button type="button" className="button" onClick={() => setShareOpen(false)}>取消</button>
          <button
            type="button"
            className="button primary"
            disabled={busy || !selectedPrincipal || selectedPerms.length === 0}
            onClick={() => void handleGrantSubmit()}
          >
            {busy ? '套用中…' : '套用授權'}
          </button>
        </div>
      </dialog>
    </div>
  );
}
