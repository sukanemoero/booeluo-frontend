import { Icon } from '../../shared/ui/Icon.tsx';
import type { ConnectionSnapshot, ProbeState } from './contract.ts';

const labels: Record<ProbeState, string> = {
  accepted: '通過', denied: '拒絕／驗證失敗', unavailable: '無法連線', invalid_response: '回應不符',
  not_configured: '未配置', not_checked: '尚未檢查', not_applicable: '不適用',
};
const reasons: Record<string, string> = {
  endpoint_loopback_unavailable: 'Gateway 目前使用容器隔離網路，無法存取主機的 127.0.0.1。原生 Linux 可在終端執行 ./booeluo network host，再執行 ./booeluo up；亦可使用網路可達的 HTTPS Endpoint。',
  endpoint_container_network_required: '此舊式容器別名需要已配置的專用 Backend 網路。可改用本機 Host Networking 或可達的 HTTPS Endpoint。',
  endpoint_address_blocked: '目的地不符合安全連線規範。',
  endpoint_https_required: '區域網路及遠端 Backend 必須使用 HTTPS。',
  endpoint_network_disabled: '目前 Gateway 網路已停用。',
  endpoint_dns_unavailable: '無法解析主機名稱。請確認 DNS 或 VPN 設定。',
  endpoint_tcp_unavailable: '請確認 Backend 的監聽位址、Port、防火牆及 Gateway 網路。',
  endpoint_tls_unavailable: 'TLS 連線未完成。請確認有效的伺服器憑證、主機名稱及 CA 設定。',
  endpoint_health_unavailable: 'Backend 健康端點未回傳預期格式。',
  invalid_backend_endpoint: '請確認 Backend URL 的格式。',
};
export function ConnectionDiagnostics({ probe }: { probe: NonNullable<ConnectionSnapshot['probe']> }) {
  const steps: readonly [string, ProbeState][] = [
    ['目的地政策', probe.diagnostics.policy], ['DNS', probe.diagnostics.dns], ['TCP', probe.diagnostics.tcp],
    ['TLS', probe.diagnostics.tls], ['Backend API', probe.health], ['Client Token', probe.client], ['Admin Token', probe.admin],
  ];
  return <div className="connection-diagnostics">
    <h4>本次連線診斷</h4>
    <dl className="connection-probe">{steps.map(([label, state]) => <div key={label} data-probe-state={state}>
      <dt><Icon name={state === 'accepted' ? 'check' : ['denied','unavailable','invalid_response'].includes(state) ? 'alert' : 'clock'}/>{label}</dt>
      <dd>{labels[state]}</dd>
    </div>)}</dl>
    {probe.reason && <p className="connection-diagnostic-hint">{reasons[probe.reason] ?? '請確認連線設定後再次測試。'}</p>}
    {!probe.reason && (probe.client==='denied'||probe.admin==='denied') && <p className="connection-diagnostic-hint">認證遭拒，請確認 Token 與對應的後端權限。</p>}
    {!probe.reason && (probe.client==='unavailable'||probe.admin==='unavailable') && <p className="connection-diagnostic-hint">健康檢查已通過，但後續認證請求未能完成；尚不能判斷 Token 是否有效。</p>}
    {!probe.reason && (probe.client==='invalid_response'||probe.admin==='invalid_response') && <p className="connection-diagnostic-hint">認證端點回應格式不符，請確認 Backend API 版本。</p>}
    {!probe.reason && probe.health === 'accepted' && probe.client === 'accepted' && (probe.admin === 'accepted' || probe.admin === 'not_configured') && <p className="muted small">本次唯讀探測已完成；不代表所有後端功能或寫入權限均已驗證。</p>}
  </div>;
}
