import { Badge } from '../../shared/ui/common.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import type { ConnectionState } from '../../core/contracts.ts';
import type { ConnectionSnapshot, ProfileSummary } from './contract.ts';
import { ConnectionDiagnostics } from './ConnectionDiagnostics.tsx';
export function ActiveConnection({ snapshot, profile, health, checking, checkedAt, enabled, canApply, onEdit, onTest, onApply, onDisconnect }: {
  snapshot: ConnectionSnapshot; profile: ProfileSummary | null; health: ConnectionState; checking: boolean; checkedAt: string | null;
  enabled: boolean; canApply: boolean; onEdit: (p:ProfileSummary)=>void; onTest:(id:string)=>void; onApply:(id:string)=>void; onDisconnect:()=>void;
}) {
  const running = !!profile && snapshot.runningId === profile.id;
  const text = !profile ? '尚未選取' : !running ? '待套用' : health === 'online' ? '已連線' : health === 'degraded' ? '功能受限' : health === 'offline' ? '未連線' : '尚未確認';
  const tone = running && health==='online' ? 'good' : running && health==='offline' ? 'offline' : running && health==='degraded' ? 'warning' : 'neutral';
  return <section className="panel connection-active">
    <div className="connection-active-head"><p className="eyebrow">ACTIVE CONNECTION</p><Badge tone={tone}>{text}</Badge></div>
    <div className="connection-active-identity"><span className="connection-server-icon"><Icon name="server"/></span>
      <div><h2>{profile?.name??'選擇 Backend'}</h2><p className={profile?'connection-endpoint':'muted small'}>{profile?.url??'新增或選取一組已保存的連線。'}</p></div>
    </div>
    {profile&&<div className="connection-active-meta">
      <span>Client Token <strong>{profile.clientConfigured?'已配置':'未配置'}</strong></span>
      <span>Admin Token <strong>{profile.adminConfigured?'已配置':'未配置'}</strong></span>
      <span>Transport <strong>{profile.url.startsWith('https://')?(profile.privateCA?'HTTPS／私有 CA':'HTTPS'):'HTTP'}</strong></span>
    </div>}
    {running && checkedAt && <p className="muted small">{checking?'正在檢查 · ':''}最近觀測 {new Date(checkedAt).toLocaleString('zh-TW')}</p>}
    {profile&&snapshot.probe?.id===profile.id&&<ConnectionDiagnostics probe={snapshot.probe}/>}
    {profile&&<div className="connection-active-actions"><button type="button" className="button" disabled={!enabled} onClick={()=>onEdit(profile)}>編輯設定</button>
      <button type="button" className={'button'+(running?' primary':'')} disabled={!enabled} onClick={()=>onTest(profile.id)}><Icon name="refresh"/>測試連線</button>
      {!running&&<button type="button" className="button primary" disabled={!canApply} onClick={()=>onApply(profile.id)}>套用並重新連線</button>}
      {(snapshot.activeId!==null||snapshot.runningId!==null||snapshot.applyRequired)&&<button type="button" className="button connection-quiet" disabled={!canApply} onClick={onDisconnect}>中斷連線</button>}
    </div>}
  </section>;
}
