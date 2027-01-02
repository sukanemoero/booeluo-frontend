import { useState, useSyncExternalStore } from 'react';
import { t } from '../../shared/text.ts';
import { Badge, Notice, PageHeader } from '../../shared/ui/common.tsx';
import { DisclosureGroup, PropertyList, SummaryStrip } from '../../shared/ui/Information.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import { needsAttention, serviceCounts } from './presentation.ts';
import { brokerNeedsAttention } from './messaging-model.ts';
import type { ServiceHealth } from './contract.ts';
import type { StatusController, StatusSnapshot } from './status.ts';
const labels = { offline: '離線', online: '正常', degraded: '部分功能受限', unknown: '尚未確認', disabled: '已停用' };
const tones = { offline: 'offline', online: 'good', degraded: 'warning', unknown: 'neutral', disabled: 'neutral' } as const;
const descriptions: Record<string, string> = {
  readiness_observed: 'API 可正常接收支援的工作。', read_observed: '已確認圖庫讀取 API 可用。',
  workers_ready: '所有必要角色均有正常實例。', required_roles_missing: '至少一個必要角色缺少就緒實例。請展開查看。', workers_degraded: '部分必要角色回報異常。',
  core_ingestion_ready: 'Core 上傳管線已就緒，未實測掃描結果或病毒碼時效。',
  core_ingestion_disabled: '此部署已關閉 Core 直接上傳，無法提交新圖片。',
  core_ingestion_not_ready: 'Core 上傳管線未就緒，請確認上傳設定及掃描、解碼服務。',
  core_ingestion_unobserved: '未取得 Core 上傳就緒狀態。',
  scanner_ready: '最新有效的 ingestion 心跳回報掃描服務正常。', scanner_unobserved: '未取得有效的掃描健康檢查；不能判定掃描安全。', scanner_unavailable: '後端無法連接掃描器；新圖不得繞過安全閘門。', signatures_stale: '病毒庫過期；圖片入庫受限。', signatures_unknown: '病毒庫資訊未知；圖片入庫受限。',
  ai_disabled: '後端設定已停用 AI；不是故障。', ai_ready_reported: '已設定的能力回報就緒；不代表已成功呼叫模型。', ai_not_configured: 'AI 已啟用，但沒有已配置的能力。', ai_capability_blocked: '至少一個已配置的能力尚未就緒。',
  adapter_not_installed: '目前使用獨立離線模式，不執行後端探測。', not_observed: '尚未收到健康資料。', offline: '無法存取 API；不代表所有後端服務已停止。', timeout: '健康檢查逾時；請重新檢查連線。', unavailable: 'API 回應失敗或格式無法確認。', forbidden: '缺少必要監控權限。', unauthenticated: 'Gateway 或後端認證失敗。', login_required: '登入後可讀取此保護端點的狀態。', not_found: 'API 路由不存在或尚未開放。', observed: '已取得後端狀態快照。', http_json_received: '已收到有效 JSON 回應。',
  security_ready: 'Security OIDC 驗證服務可正常回應。', security_unavailable: 'Security OIDC 服務無法連線；已封鎖新登入與工作階段更新。', security_not_configured: '尚未設定獨立 Security OIDC 端點。',
  core_ready: 'Core 服務與資源目錄就緒；即使 Backend 離線仍可獨立運作。', core_not_ready: 'Core 服務回報尚未就緒。', core_readiness_unconfirmed: '已讀取 Core 能力，但未確認資料庫就緒狀態。', core_unavailable: '無法連線至 Core 服務。', core_not_configured: '尚未設定獨立 Core 服務端點。',
  backend_ready: 'Backend 處理與搜尋服務就緒。', backend_not_ready: 'Backend 已回應但部分相依尚未就緒。', backend_unavailable: '無法連線至 Backend；Core 與可用圖庫功能不受影響。', backend_not_configured: '尚未設定獨立 Backend 服務端點。',
};
export function serviceReasonLabel(reason: string): string {
  if (descriptions[reason]) return descriptions[reason];
  if (reason.endsWith('_forbidden') || reason.endsWith('_unauthenticated')) return '缺少監控權限或憑證無效，不能判斷服務是否停止。';
  if (reason.endsWith('_not_found')) return '後端 API 路由未開放，或版本不相容。';
  if (reason.endsWith('_timeout')) return '此項健康檢查逾時。';
  return '目前無法確認此項服務狀態，請查看診斷代碼。';
}
const explanation = serviceReasonLabel;
function stateLabel(snapshot: StatusSnapshot) { return snapshot.checking && !snapshot.checkedAt ? t.checking : snapshot.state === 'online' ? '連線' : labels[snapshot.state]; }
export function ServerStatus({ status, compact = false }: { status: StatusController; compact?: boolean }) {
  const snapshot = useSyncExternalStore(status.subscribe, status.getSnapshot);
  return <span className={`server-status ${compact ? 'compact-status' : ''}`} data-testid="server-status">
    <span className="status-caption">{t.system}</span>
    <Badge tone={tones[snapshot.state]}>{stateLabel(snapshot)}</Badge>
  </span>;
}
const serviceLabels: Record<ServiceHealth['id'], string> = { security: 'Security (OIDC)', core: 'Core Service', backend: 'Backend Service', processing: 'Processing API', booru: 'Moebooru', scanner: 'Security Scanner', workers: 'Workers / Queue', ai: 'AI Providers' };
function ServiceList({ services }: { services: readonly ServiceHealth[] }) {
  return <DisclosureGroup label="服務詳細狀態" items={services.map(service => ({
    id: service.id,
    title: <><Icon name={service.id === 'scanner' || service.id === 'security' ? 'shield' : 'server'} /><span>{serviceLabels[service.id]}</span><Badge tone={tones[service.state]}>{labels[service.state]}</Badge></>,
    summary: explanation(service.reason),
    defaultOpen: needsAttention(service.state),
    children: <PropertyList items={[...(service.details ?? []).map(d => [d.label, d.value] as const), ['診斷代碼', <code>{service.reason}</code>]]} />,
  }))} />;
}
export function SystemPage({ status }: { status: StatusController }) {
  const snapshot = useSyncExternalStore(status.subscribe, status.getSnapshot);
  const [onlyIssues,setOnlyIssues]=useState(false);
  const counts=serviceCounts(snapshot.services);
  const visible=onlyIssues?snapshot.services.filter(s=>needsAttention(s.state)):snapshot.services;
  const get = (id: ServiceHealth['id']) => snapshot.services.find((s) => s.id === id)?.state ?? 'unknown';
  return <>
    <PageHeader headingLevel={2} eyebrow="SYSTEM / OVERVIEW" title={t.system} description="查看功能可用性及各服務的詳細診斷。" action={<button className="button" disabled={snapshot.checking} onClick={() => { void status.check(); }}><Icon name="refresh" />{snapshot.checking ? t.checking : t.refresh}</button>} />
    <section className={`connection-panel panel connection-${snapshot.state}`}>
      <div className="connection-icon"><Icon name={snapshot.state === 'offline' ? 'offline' : snapshot.state === 'online' ? 'check' : 'server'} /></div>
      <div><p className="eyebrow">BACKEND CONNECTION</p><h2>{stateLabel(snapshot)}</h2><p>{snapshot.state === 'degraded' ? 'API 已回應，但有服務異常或尚未確認。' : explanation(snapshot.reason)}</p>{snapshot.reason === 'adapter_not_installed' && <code>BACKEND_ADAPTER_NOT_INSTALLED</code>}<small>{t.lastCheck}：{snapshot.checkedAt ? new Date(snapshot.checkedAt).toLocaleString('zh-TW', { hour12: false }) : t.notYet}</small></div>
      <Badge tone={tones[snapshot.state]}>{snapshot.checking ? t.checking : snapshot.reason === 'adapter_not_installed' ? '離線模式' : snapshot.reason === 'observed' ? '已取得快照' : '尚未確認'}</Badge>
    </section>
    <section className="panel panel-body">
      <h2>功能可用性</h2>
      <SummaryStrip label="功能可用性" items={[
        { id: 'library', label: '圖庫讀取', value: <Badge tone={tones[get('booru')]}>{labels[get('booru')]}</Badge> },
        { id: 'scanner', label: '安全入庫', value: <Badge tone={get('scanner') === 'degraded' ? 'warning' : 'neutral'}>{get('scanner') === 'degraded' ? '安全閘門受限' : '依後端逐檔驗證'}</Badge> },
        { id: 'ai', label: 'AI 分析', value: <Badge tone={snapshot.aiPlanAvailable ? 'good' : 'neutral'}>{snapshot.aiPlanAvailable ? '分析方案可選' : get('ai') === 'disabled' ? '已停用' : '尚未確認可用方案'}</Badge> },
        { id: 'frontend', label: 'Frontend', value: <Badge tone="good">{t.frontendReady}</Badge>, detail: <>{t.operational} · Browser UI / React + TypeScript</> },
      ]} />
      <SummaryStrip label="服務摘要" items={[
        {id:'online',label:'正常',value:counts.online},{id:'degraded',label:'部分受限',value:counts.degraded},{id:'offline',label:'離線',value:counts.offline},{id:'unknown',label:'尚未確認',value:counts.unknown},{id:'disabled',label:'已停用',value:counts.disabled},
      ]}/>
      <div className="operations-toolbar"><h2>服務詳細狀態</h2><label className="checkbox-label"><input type="checkbox" checked={onlyIssues} onChange={e=>setOnlyIssues(e.target.checked)}/>只看異常／尚未確認</label></div>
      {visible.length?<ServiceList services={visible}/>:<p>本次服務摘要中沒有符合篩選條件的項目。</p>}
      {snapshot.messaging?.error&&<p className="small">Messaging 尚未確認：{snapshot.messaging.error}。請查看 Queue / Messaging。</p>}
      {snapshot.messaging?.data?.backends.some(brokerNeedsAttention)&&<p className="small">Messaging 有需要注意或尚未確認的項目，請查看 Queue / Messaging。</p>}
      <p className="muted small">上述數量是服務摘要項目數，不是 Worker 或實體伺服器總數。</p>
    </section>
    <Notice>服務狀態取自後端回應與心跳。未提供的端點或指標不會猜測；AI 就緒不等於實際推論已通過。</Notice>
  </>;
}
