import { useSyncExternalStore } from 'react';
import { t } from '../../shared/text.ts';
import { Badge, Notice, PageHeader } from '../../shared/ui/common.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import type { ServiceHealth } from './contract.ts';
import type { StatusController, StatusSnapshot } from './status.ts';
const labels = { offline: '離線', online: '正常', degraded: '部分功能受限', unknown: '尚未確認', disabled: '已停用' };
const tones = { offline: 'offline', online: 'good', degraded: 'warning', unknown: 'neutral', disabled: 'neutral' } as const;
const descriptions: Record<string, string> = {
  readiness_observed: 'API 可正常接收支援的工作。', read_observed: '已確認圖庫讀取 API 可用。',
  workers_ready: '所有必要角色均有正常實例。', required_roles_missing: '至少一個必要角色缺少就緒實例。請展開查看。', workers_degraded: '部分必要角色回報異常。',
  scanner_ready: '最新有效的 ingestion 心跳回報掃描服務正常。', scanner_unobserved: '未取得有效的掃描健康檢查；不能判定掃描安全。', scanner_unavailable: '後端無法連接掃描器；新圖不得繞過安全閘門。', signatures_stale: '病毒庫過期；圖片入庫受限。', signatures_unknown: '病毒庫資訊未知；圖片入庫受限。',
  ai_disabled: '後端設定已停用 AI；不是故障。', ai_ready_reported: '已設定的能力回報就緒；不代表已成功呼叫模型。', ai_not_configured: 'AI 已啟用，但沒有已配置的能力。', ai_capability_blocked: '至少一個已配置的能力尚未就緒。',
  adapter_not_installed: '目前使用獨立離線模式，不執行後端探測。', not_observed: '尚未收到健康資料。', offline: '無法存取 API；不代表所有後端服務已停止。', timeout: '健康檢查逾時；請重新檢查連線。', unavailable: 'API 回應失敗或格式無法確認。', forbidden: '缺少必要監控權限。', unauthenticated: 'Gateway 或後端認證失敗。', not_found: 'API 路由不存在或尚未開放。', observed: '已取得後端狀態快照。',
};
function explanation(reason: string): string {
  if (descriptions[reason]) return descriptions[reason];
  if (reason.endsWith('_forbidden') || reason.endsWith('_unauthenticated')) return '缺少監控權限或憑證無效，不能判斷服務是否停止。';
  if (reason.endsWith('_not_found')) return '後端 API 路由未開放，或版本不相容。';
  if (reason.endsWith('_timeout')) return '此項健康檢查逾時。';
  return '目前無法確認此項服務狀態，請查看診斷代碼。';
}
function stateLabel(snapshot: StatusSnapshot) { return snapshot.checking && !snapshot.checkedAt ? t.checking : snapshot.state === 'online' ? '連線' : labels[snapshot.state]; }
export function ServerStatus({ status, compact = false }: { status: StatusController; compact?: boolean }) {
  const snapshot = useSyncExternalStore(status.subscribe, status.getSnapshot);
  return <span className={`server-status ${compact ? 'compact-status' : ''}`} data-testid="server-status">
    <span className="status-caption">Server status</span>
    <Badge tone={tones[snapshot.state]}>{stateLabel(snapshot)}</Badge>
  </span>;
}
const serviceLabels: Record<ServiceHealth['id'], string> = { processing: 'Processing API', booru: 'Moebooru', scanner: 'Security Scanner', workers: 'Workers / Queue', ai: 'AI Providers' };
function ServiceCard({ service }: { service: ServiceHealth }) {
  return <details className="panel service-card service-detail">
    <summary>
      <span className="service-title"><Icon name={service.id === 'scanner' ? 'shield' : 'server'} /><span className="service-name">{serviceLabels[service.id]}</span><Icon name="chevron" /></span>
      <Badge tone={tones[service.state]}>{labels[service.state]}</Badge>
      <span className="service-summary">{explanation(service.reason)}</span>
    </summary>
    <dl className="diagnostic-fields">
      {(service.details ?? []).map((d, i) => <div key={i}><dt>{d.label}</dt><dd>{d.value}</dd></div>)}
      <div><dt>診斷代碼</dt><dd><code>{service.reason}</code></dd></div>
    </dl>
  </details>;
}
export function SystemPage({ status }: { status: StatusController }) {
  const snapshot = useSyncExternalStore(status.subscribe, status.getSnapshot);
  const get = (id: ServiceHealth['id']) => snapshot.services.find((s) => s.id === id)?.state ?? 'unknown';
  return <>
    <PageHeader eyebrow="SYSTEM / OVERVIEW" title={t.system} description="查看功能可用性及各服務的詳細診斷。" action={<button className="button" disabled={snapshot.checking} onClick={() => { void status.check(); }}><Icon name="refresh" />{snapshot.checking ? t.checking : t.refresh}</button>} />
    <section className={`connection-panel panel connection-${snapshot.state}`}>
      <div className="connection-icon"><Icon name={snapshot.state === 'offline' ? 'offline' : snapshot.state === 'online' ? 'check' : 'server'} /></div>
      <div><p className="eyebrow">BACKEND CONNECTION</p><h2>{stateLabel(snapshot)}</h2><p>{snapshot.state === 'degraded' ? 'API 已回應，但有服務異常或尚未確認。' : explanation(snapshot.reason)}</p>{snapshot.reason === 'adapter_not_installed' && <code>BACKEND_ADAPTER_NOT_INSTALLED</code>}<small>{t.lastCheck}：{snapshot.checkedAt ? new Date(snapshot.checkedAt).toLocaleString('zh-TW') : t.notYet}</small></div>
      <Badge tone={tones[snapshot.state]}>{snapshot.checking ? t.checking : snapshot.reason === 'adapter_not_installed' ? '離線模式' : snapshot.reason === 'observed' ? '已取得快照' : '尚未確認'}</Badge>
    </section>
    <section className="panel function-status" aria-label="功能可用性">
      <div><strong>圖庫讀取</strong><Badge tone={tones[get('booru')]}>{labels[get('booru')]}</Badge></div>
      <div><strong>安全入庫</strong><Badge tone={get('scanner') === 'degraded' ? 'warning' : 'neutral'}>{get('scanner') === 'degraded' ? '安全閘門受限' : '依後端逐檔驗證'}</Badge></div>
      <div><strong>AI 分析</strong><Badge tone={snapshot.aiPlanAvailable ? 'good' : 'neutral'}>{snapshot.aiPlanAvailable ? '分析方案可選' : get('ai') === 'disabled' ? '已停用' : '尚未確認可用方案'}</Badge></div>
    </section>
    <div className="status-grid">
      <section className="panel service-card"><div className="service-title"><Icon name="grid" /><h2>Frontend</h2></div><Badge tone="good">{t.frontendReady}</Badge><p>{t.operational}</p><small>Browser UI / React + TypeScript</small></section>
      {snapshot.services.map((service) => <ServiceCard key={service.id} service={service} />)}
    </div>
    <Notice>服務狀態取自後端回應與心跳。未提供的端點或指標不會猜測；AI 就緒不等於實際推論已通過。</Notice>
  </>;
}
