import { useCallback, useState } from 'react';
import { useRequest } from '../../shared/use-request.ts';
import { Badge, EmptyState, Loading, Notice, OfflineState, PageHeader } from '../../shared/ui/common.tsx';
import { CompactToolbar, PropertyList, ResourceRow } from '../../shared/ui/Information.tsx';
import type { CoreRegistryAPI, CoreResourceKind } from './contract.ts';

const kindOptions: readonly (CoreResourceKind | 'all')[] = ['all', 'connection', 'model', 'profile', 'strategy'];

export function CoreRegistryPanel({ api }: { api: CoreRegistryAPI | null }) {
  const [kind, setKind] = useState<CoreResourceKind | 'all'>('all');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const caps = useRequest(useCallback((signal: AbortSignal) => api ? api.getCapabilities({ signal }) : Promise.resolve(null), [api]));
  const resources = useRequest(useCallback((signal: AbortSignal) => api ? api.listResources(kind === 'all' ? {} : { kind }, { signal }) : Promise.resolve(null), [api, kind]));
  const revisions = useRequest(useCallback((signal: AbortSignal) => api && selectedId !== null ? api.listRevisions(selectedId, undefined, { signal }) : Promise.resolve(null), [api, selectedId]));
  if (!api) {
    return <>
      <PageHeader headingLevel={2} eyebrow="CORE / REGISTRY" title="Core Resource Registry" description="直接透過 BFF 讀取 Core OpenAPI 1.1.0 能力與唯讀資源目錄。" />
      <Notice>目前部署尚未設定 Core 服務端點，因此未啟用 Core Registry 讀取。</Notice>
    </>;
  }
  return <>
    <PageHeader headingLevel={2} eyebrow="CORE / REGISTRY" title="Core Resource Registry" description="以獨立 Core 權杖（aud=core-api）唯讀查詢 Core 資源目錄；即使 Backend 離線仍可獨立檢視。" action={<button type="button" className="button" onClick={() => { caps.refresh(); resources.refresh(); }}>重新讀取</button>} />
    <section className="panel panel-body">
      <h3>Core 能力旗標（/core/v1/capabilities）</h3>
      {caps.phase === 'loading' ? <Loading /> : caps.phase === 'error' ? <OfflineState compact error={caps.error} retry={caps.refresh} /> : caps.data && (
        <PropertyList items={[
          ['API Version', caps.data.version],
          ['OIDC 認證設定', caps.data.authenticationConfigured ? '已設定' : '未設定'],
          ['Resource Registry', caps.data.resourceRegistry ? '啟用' : '停用'],
          ['Registry Snapshots', caps.data.registrySnapshots ? '啟用' : '停用'],
          ['Service Delegation', caps.data.serviceDelegation ? '啟用' : '停用'],
          ['Ingestion', caps.data.ingestion ? '啟用' : '停用'],
        ]} />
      )}
    </section>
    <section className="panel panel-body">
      <CompactToolbar label="Core 資源篩選">
        <h3>已授權資源（/core/v1/resources）</h3>
        <label>類型<select value={kind} onChange={e => { const v = kindOptions.find(x => x === e.target.value); if (v) { setKind(v); setSelectedId(null); } }}>
          {kindOptions.map(k => <option key={k} value={k}>{k === 'all' ? '全部' : k}</option>)}
        </select></label>
      </CompactToolbar>
      {resources.phase === 'loading' ? <Loading /> : resources.phase === 'error' ? <OfflineState compact error={resources.error} retry={resources.refresh} /> : !resources.data?.items.length ? <EmptyState title="尚無可檢視資源" description="目前沒有符合篩選條件且經 Core 授權的資源。" /> : resources.data.items.map(item => (
        <ResourceRow key={item.id} primary={`${item.name} (#${item.id})`}
          secondary={`${item.kind} · Generation ${item.generation} · Active revision ${item.activeRevisionId ?? '無'}`}
          status={<Badge tone={item.state === 'active' ? 'good' : 'neutral'}>{item.state}</Badge>}
          actions={<button type="button" className="button small-button" onClick={() => setSelectedId(item.id)}>檢視修訂紀錄</button>} />
      ))}
    </section>
    {selectedId !== null && <section className="panel panel-body">
      <h3>資源 #{selectedId} 修訂紀錄</h3>
      {revisions.phase === 'loading' ? <Loading /> : revisions.phase === 'error' ? <OfflineState compact error={revisions.error} retry={revisions.refresh} /> : !revisions.data?.items.length ? <p className="muted small">沒有修訂紀錄。</p> : (
        <PropertyList items={revisions.data.items.map(rev => [`Revision #${rev.id}`, `${rev.state}${rev.createdAt ? ' · ' + rev.createdAt : ''}`] as const)} />
      )}
    </section>}
    <Notice>Core OpenAPI 1.1.0 的寫入端點目前僅接受 Core BrowserSession + CSRF，尚未支援 Bearer 憑證；BFF 會拒絕未支援的寫入，並已於服務契約提案中列出需求。</Notice>
  </>;
}
