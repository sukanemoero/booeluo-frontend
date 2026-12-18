import { Badge } from '../../shared/ui/common.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import type { ConnectionSnapshot } from './contract.ts';
const providers = { 'secret-service':'Automatic Unlock / 系統鑰匙圈','secret-file':'Automatic Unlock / Secret File','passphrase':'Manual Unlock / 私鑰密碼' } as const;
export function VaultPanel({ snapshot, busy, onInit, onLock }: { snapshot:ConnectionSnapshot; busy:boolean; onInit:()=>void; onLock:()=>void }) {
  const unlocked=snapshot.state==='unlocked';
  return <details className="panel connection-vault" open={unlocked?undefined:true}>
    <summary><span className="connection-profile-icon"><Icon name="shield"/></span>
      <span className="connection-vault-label"><strong>Credential Vault</strong><span className="muted small">SQLite · age PQC · {providers[snapshot.keyProvider]}</span></span>
      <Badge tone={unlocked?'good':'neutral'}>{unlocked?'已解鎖':snapshot.state==='locked'?'已鎖定':'尚未初始化'}</Badge><Icon name="chevron" className="connection-disclosure-chevron"/>
    </summary>
    <div className="connection-vault-body">
      <p>ML-KEM-768 + X25519 加密保護靜態憑證；Token 不會由 API 讀回，也不保存在瀏覽器。</p>
      <p className="muted small">金鑰來源由部署時選擇，備份、遷移與輪替由可信任的終端管理。</p>
      {snapshot.state==='uninitialized'&&<button type="button" className="button primary" disabled={busy} onClick={onInit}>初始化 Vault</button>}
      {unlocked&&<button type="button" className="button" disabled={busy} onClick={onLock}>鎖定 Vault</button>}
      {snapshot.state==='locked'&&<p className="connection-diagnostic-hint">請停止並重新啟動 Gateway 解鎖；確認原有金鑰來源可用。</p>}
    </div>
  </details>;
}
export function RecoveryPanel() {
  return <details className="panel connection-vault"><summary><span className="connection-profile-icon"><Icon name="folder"/></span><span className="connection-vault-label"><strong>Backup &amp; Recovery</strong><span className="muted small">金鑰備份、資料復原與安全說明</span></span><Icon name="chevron" className="connection-disclosure-chevron"/></summary>
    <div className="connection-vault-body"><p>請先停止 Gateway，再使用部署工具備份加密資料及獨立復原金鑰。不要刪除或重建既有 Vault。</p><code>./booeluo vault backup DIR</code><code>./booeluo vault export-identity DIR</code><p className="muted small">參考 docs/configuration.md 的 Vault 遷移與復原章節。管理寫入仍須部署端 opt-in 與後端授權。PQC 靜態加密不等於網路傳輸或已解鎖程序安全。</p></div>
  </details>;
}
