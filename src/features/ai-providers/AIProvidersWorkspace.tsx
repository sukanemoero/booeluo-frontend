import { useCallback, useState } from 'react';
import { useRequest } from '../../shared/use-request.ts';
import { Badge, EmptyState, Loading, Notice, OfflineState, PageHeader } from '../../shared/ui/common.tsx';
import { CompactToolbar, PropertyList, ResourceRow } from '../../shared/ui/Information.tsx';
import { ConfigEditor } from '../../shared/config-editor/ConfigEditor.tsx';
import { createDraftState, type ConfigDraftState } from '../../shared/config-editor/state.ts';
import type {
  CorePermission,
  CoreRegistryAPI,
  CoreResource,
  CoreResourceKind,
} from '../core-registry/index.ts';

type WorkspaceTab = 'overview' | 'profiles' | 'connections' | 'models';

const ALL_PERMS: readonly CorePermission[] = ['view', 'use', 'edit', 'delete', 'share', 'manage'];

function deriveTlsLabel(settings: Record<string, unknown>): string {
  const endpoint = typeof settings.endpoint === 'string' ? settings.endpoint : '';
  if (endpoint.startsWith('http://')) return '無 TLS（僅限政策允許的本機 HTTP，不可附帶憑證）';
  const hasCa = Boolean(settings.tls_ca_ref);
  const hasMtls = Boolean(settings.tls_client_cert_ref && settings.tls_client_key_ref);
  if (hasCa && hasMtls) return '自訂 CA + 雙向 mTLS（自動推導）';
  if (hasMtls) return '系統 CA + 雙向 mTLS（自動推導）';
  if (hasCa) return '自訂 CA HTTPS（自動推導）';
  return '系統 CA HTTPS（自動推導）';
}

export function AIProvidersWorkspace({ api }: { api: CoreRegistryAPI | null }) {
  const [tab, setTab] = useState<WorkspaceTab>('overview');
  const [selected, setSelected] = useState<CoreResource | null>(null);
  const [draft, setDraft] = useState<ConfigDraftState | null>(null);
  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<CoreResourceKind>('connection');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [principalQuery, setPrincipalQuery] = useState('');
  const [targetPrincipalId, setTargetPrincipalId] = useState('');
  const [targetPrincipalType, setTargetPrincipalType] = useState<'user' | 'group'>('user');
  const [selectedPerms, setSelectedPerms] = useState<readonly CorePermission[]>(['view', 'use']);

  const kindFilter: CoreResourceKind | undefined =
    tab === 'connections' ? 'connection' : tab === 'models' ? 'model' : tab === 'profiles' ? 'profile' : undefined;

  const list = useRequest(
    useCallback(
      (signal: AbortSignal) => (api ? api.listResources(kindFilter ? { kind: kindFilter } : {}, { signal }) : Promise.resolve(null)),
      [api, kindFilter],
    ),
  );
  const permissions = useRequest(
    useCallback(
      (signal: AbortSignal) => (api && selected ? api.getPermissions(selected.id, undefined, { signal }) : Promise.resolve(null)),
      [api, selected],
    ),
  );
  const effective = useRequest(
    useCallback(
      (signal: AbortSignal) => (api && selected ? api.getEffectivePermissions(selected.id, undefined, { signal }) : Promise.resolve(null)),
      [api, selected],
    ),
  );
  const principals = useRequest(
    useCallback(
      (signal: AbortSignal) => (api && principalQuery.trim() ? api.searchPrincipals({ q: principalQuery.trim() }, { signal }) : Promise.resolve([])),
      [api, principalQuery],
    ),
  );

  if (!api) {
    return (
      <>
        <PageHeader eyebrow="AI PROVIDERS" title="AI Providers" description="集中管理 Connections、Models、Profiles、憑證與存取權限。" />
        <Notice>尚未設定 Core 服務端點，無法管理 AI Providers 資源。</Notice>
      </>
    );
  }

  const openResource = async (item: CoreResource) => {
    setSelected(item);
    setStatusMsg(null);
    if (item.activeRevisionId !== null) {
      try {
        const rev = await api.getRevision(item.id, item.activeRevisionId, { view: 'editor' });
        setDraft(createDraftState(item.kind, { ...rev.settings }));
        return;
      } catch {
        // Fallback to empty draft if caller lacks edit permission
      }
    }
    setDraft(createDraftState(item.kind, {}));
  };

  const handleCreate = async () => {
    if (!newName.trim()) return;
    setStatusMsg(null);
    const defaultSettings: Record<string, unknown> =
      newKind === 'connection'
        ? { protocol: 'https-json', endpoint: 'https://api.example.com/v1', credential_ref: `security:${newName.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-')}` }
        : newKind === 'model'
          ? { model_code: 'gpt-4o-mini', capabilities: ['vision'] }
          : newKind === 'profile'
            ? { schema_version: 1, workflow_contract: 'vision_analysis', workflow_version: 1 }
            : { semantics_version: 1, timeout_seconds: 30 };
    try {
      const created = await api.createResource({ kind: newKind, name: newName.trim(), settings: defaultSettings });
      setNewName('');
      setStatusMsg(`已建立 ${created.kind}「${created.name}」（草稿修訂 #${created.draftRevisionId}）。`);
      list.refresh();
    } catch {
      setStatusMsg('建立資源失敗，請確認權限與設定內容。');
    }
  };

  const handleSaveRevision = async () => {
    if (!selected || !draft || !draft.parseValid || draft.diagnostics.length > 0) return;
    setStatusMsg(null);
    try {
      const saved = await api.createRevision(selected.id, { generation: selected.generation, settings: draft.canonical });
      setSelected(saved);
      setStatusMsg(`已建立新修訂 #${saved.draftRevisionId}（尚未啟用）。`);
      list.refresh();
    } catch {
      setStatusMsg('儲存修訂失敗，可能是版本衝突（CAS）或權限不足。');
    }
  };

  const handleActivate = async () => {
    if (!selected || selected.activeRevisionId === null) return;
    setStatusMsg(null);
    try {
      const active = await api.activateRevision(selected.id, { generation: selected.generation, revision_id: selected.activeRevisionId });
      setSelected(active);
      setStatusMsg(`已啟用修訂 #${active.activeRevisionId}。`);
      list.refresh();
    } catch {
      setStatusMsg('啟用失敗，請確認權限與相依資源狀態。');
    }
  };

  const handleArchive = async () => {
    if (!selected) return;
    setStatusMsg(null);
    try {
      const archived = await api.archiveResource(selected.id, { generation: selected.generation });
      setSelected(archived);
      setStatusMsg(`已封存資源「${archived.name}」。`);
      list.refresh();
    } catch {
      setStatusMsg('封存失敗，請確認 delete 權限。');
    }
  };

  const handleApplyGrant = async (action: 'grant' | 'revoke') => {
    if (!selected || !targetPrincipalId) return;
    const pid = Number(targetPrincipalId);
    if (!Number.isInteger(pid) || pid <= 0) return;
    setStatusMsg(null);
    try {
      const updated = await api.patchPermissions(selected.id, {
        generation: selected.generation,
        ops: selectedPerms.map(permission => ({
          action,
          permission,
          ...(targetPrincipalType === 'user' ? { user_id: pid } : { group_id: pid }),
        })),
      });
      setSelected(updated);
      setStatusMsg(action === 'grant' ? '已更新授權。' : '已撤銷授權。');
      permissions.refresh();
      effective.refresh();
    } catch {
      setStatusMsg('權限變更失敗（需具備 share + 目標權限，且敏感操作需 step-up / aal2）。');
    }
  };

  const togglePerm = (perm: CorePermission) => {
    setSelectedPerms(prev => (prev.includes(perm) ? prev.filter(p => p !== perm) : [...prev, perm]));
  };

  return (
    <>
      <PageHeader
        eyebrow="AI PROVIDERS"
        title="AI Providers"
        description="單一授權來源（Core Registry）管理 Connections、Models、Profiles、憑證與存取權限；無需重啟或修改部署 YAML。"
        action={<button type="button" className="button" onClick={() => list.refresh()}>重新整理</button>}
      />

      <div className="compact-toolbar" role="tablist" aria-label="AI Providers 頁面">
        {([
          ['overview', '總覽'],
          ['profiles', 'Profiles'],
          ['connections', 'Connections'],
          ['models', 'Models'],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`button small-button ${tab === key ? 'primary' : ''}`}
            onClick={() => { setTab(key); setSelected(null); setDraft(null); }}
          >
            {label}
          </button>
        ))}
      </div>

      {statusMsg && <Notice>{statusMsg}</Notice>}

      <section className="panel panel-body">
        <h3>建立新資源</h3>
        <div className="compact-toolbar">
          <label>
            類型{' '}
            <select value={newKind} onChange={e => setNewKind(e.target.value as CoreResourceKind)}>
              <option value="connection">Connection</option>
              <option value="model">Model</option>
              <option value="profile">Profile</option>
              <option value="strategy">Strategy（相容）</option>
            </select>
          </label>
          <label>
            名稱 <input type="text" value={newName} onChange={e => setNewName(e.target.value)} placeholder="例：openai-main" />
          </label>
          <button type="button" className="button" onClick={handleCreate}>建立草稿</button>
        </div>
      </section>

      <section className="panel panel-body">
        <h3>{tab === 'overview' ? '所有資源' : tab}</h3>
        {list.phase === 'loading' ? (
          <Loading />
        ) : list.phase === 'error' ? (
          <OfflineState compact error={list.error} retry={list.refresh} />
        ) : !list.data?.items.length ? (
          <EmptyState title="尚未設定 AI Provider" description="平台基礎圖庫與上傳功能可獨立運作；可於上方新增 Connection、Model 與 Profile。" />
        ) : (
          list.data.items.map(item => (
            <ResourceRow
              key={item.id}
              primary={`${item.name} (#${item.id})`}
              secondary={`${item.kind} · Generation ${item.generation} · Active revision ${item.activeRevisionId ?? '無'}`}
              status={<Badge tone={item.state === 'active' ? 'good' : 'neutral'}>{item.state}</Badge>}
              actions={<button type="button" className="button small-button" onClick={() => openResource(item)}>管理</button>}
            />
          ))
        )}
      </section>

      {selected && draft && (
        <section className="panel panel-body">
          <h3>{selected.name}（{selected.kind} · #{selected.id}）</h3>
          <div className="compact-toolbar">
            <button type="button" className="button small-button" disabled={!draft.parseValid || draft.diagnostics.length > 0} onClick={handleSaveRevision}>儲存為新修訂</button>
            <button type="button" className="button small-button" disabled={selected.activeRevisionId === null} onClick={handleActivate}>啟用修訂</button>
            <button type="button" className="button small-button" onClick={handleArchive}>封存資源</button>
          </div>

          {selected.kind === 'connection' && (
            <div className="panel panel-body">
              <h4>連線傳輸與認證（自動推導 TLS）</h4>
              <PropertyList items={[
                ['推導 TLS 模式', deriveTlsLabel(draft.canonical)],
                ['憑證參照（不含明文）', typeof draft.canonical.credential_ref === 'string' ? draft.canonical.credential_ref : '未設定'],
              ]} />
              <p className="small muted">API Key、CA 憑證與用戶端憑證/私鑰請透過獨立的 write-only 憑證上傳流程送交 Security/OpenBao；明文金鑰不會出現在 JSON/YAML 編輯器或匯出內容中。</p>
            </div>
          )}

          <ConfigEditor state={draft} onChange={setDraft} />

          <div className="panel panel-body">
            <h4>資源共享與權限（Owner / Users / Groups）</h4>
            <div className="compact-toolbar">
              <button type="button" className="button small-button" onClick={() => setSelectedPerms(['view'])}>Read</button>
              <button type="button" className="button small-button" onClick={() => setSelectedPerms(['view', 'use'])}>Use</button>
              <button type="button" className="button small-button" onClick={() => setSelectedPerms(['view', 'use', 'edit'])}>Write</button>
            </div>
            <div className="compact-toolbar">
              {ALL_PERMS.map(perm => (
                <label key={perm}>
                  <input type="checkbox" checked={selectedPerms.includes(perm)} onChange={() => togglePerm(perm)} /> {perm}
                </label>
              ))}
            </div>
            <div className="compact-toolbar">
              <label>
                對象類型{' '}
                <select value={targetPrincipalType} onChange={e => setTargetPrincipalType(e.target.value as 'user' | 'group')}>
                  <option value="user">User</option>
                  <option value="group">Group</option>
                </select>
              </label>
              <label>搜尋對象 <input type="text" value={principalQuery} onChange={e => setPrincipalQuery(e.target.value)} placeholder="名稱關鍵字" /></label>
              <label>對象 ID <input type="text" value={targetPrincipalId} onChange={e => setTargetPrincipalId(e.target.value)} placeholder="正整數" /></label>
              <button type="button" className="button small-button" onClick={() => handleApplyGrant('grant')}>授權</button>
              <button type="button" className="button small-button" onClick={() => handleApplyGrant('revoke')}>撤銷</button>
            </div>
            {principals.data && principals.data.length > 0 && (
              <p className="small muted">搜尋結果：{principals.data.map(p => `${p.type}:${p.name}(#${p.id})`).join('、')}</p>
            )}
            {effective.data && (
              <PropertyList items={[
                ['我的有效權限', effective.data.effectivePermissions.join(', ') || '無'],
                ['是否為擁有者', effective.data.isOwner ? '是' : '否'],
                ['相依資源檢查', effective.data.dependencies.length === 0 ? '無相依' : effective.data.dependencies.map(d => d.visible ? `${d.kind}:${d.name}(${d.targetCanUse ? '可用' : '缺少 use'})` : `${d.kind}:受限資源(${d.targetCanUse ? '可用' : '缺少 use'})`).join('；')],
              ]} />
            )}
            {permissions.data && permissions.data.items.length > 0 && (
              <ul>
                {permissions.data.items.map(g => (
                  <li key={g.id} className="small">{g.principalType} {g.principalName ?? `#${g.principalId}`} — {g.permission}</li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}
    </>
  );
}
