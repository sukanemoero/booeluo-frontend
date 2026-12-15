import { Badge } from '../../shared/ui/common.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import type { ConnectionSnapshot, ProfileSummary } from './contract.ts';
import { ConnectionDiagnostics } from './ConnectionDiagnostics.tsx';

export function ProfileList({ snapshot, enabled, canApply, activeCardId, onAdd, onEdit, onTest, onApply, onRemove }: {
  snapshot:ConnectionSnapshot; enabled:boolean; canApply:boolean; activeCardId:string|null;
  onAdd:()=>void; onEdit:(profile:ProfileSummary)=>void; onTest:(id:string)=>void; onApply:(id:string)=>void; onRemove:(id:string)=>void;
}) {
  return <section className="panel connection-profiles">
    <header className="connection-list-header"><div><h2>Connection Profiles <span className="connection-count">{snapshot.profiles.length} / 16</span></h2><p className="muted small">每個工作區只使用一組連線。</p></div>
      <button type="button" className="button primary" disabled={!enabled||snapshot.profiles.length>=16} onClick={onAdd}><Icon name="plus"/>新增連線</button>
    </header>
    {snapshot.profiles.length===0&&<div className="connection-empty"><Icon name="server"/><h3>尚無已保存的連線</h3><p className="muted small">新增一台本機、區域網路或遠端 Backend。</p></div>}
    {snapshot.profiles.map(profile=><article className="connection-profile" key={profile.id}>
      <div className="connection-profile-row">
        <span className="connection-profile-icon"><Icon name="server"/></span>
        <div className="connection-profile-info"><div className="connection-profile-title"><h3>{profile.name}</h3>
          {snapshot.runningId===profile.id?<Badge tone="neutral">使用中</Badge>:snapshot.activeId===profile.id?<Badge tone="warning">待套用</Badge>:null}</div>
          <p className="connection-endpoint">{profile.url}</p>
          <p className="muted small">Client：{profile.clientConfigured?'已配置':'未配置'} · Admin：{profile.adminConfigured?'已配置':'未配置'}{profile.privateCA?' · 私有 CA':''}</p>
        </div>
        <div className="connection-profile-actions">
          {snapshot.runningId!==profile.id&&<button type="button" className="button small-button" disabled={!canApply} onClick={()=>onApply(profile.id)}>套用連線<Icon name="arrow"/></button>}
          <button type="button" className="button small-button" disabled={!enabled} onClick={()=>onTest(profile.id)}>測試</button>
          <button type="button" className="icon-button connection-profile-edit" disabled={!enabled} aria-label={'編輯 '+profile.name} title="編輯連線" onClick={()=>onEdit(profile)}><Icon name="gear"/></button>
          <button type="button" className="button small-button connection-quiet" disabled={!enabled} onClick={()=>onRemove(profile.id)}>移除</button>
        </div>
      </div>
      {snapshot.probe?.id===profile.id&&profile.id!==activeCardId&&<ConnectionDiagnostics probe={snapshot.probe}/>}
    </article>)}
  </section>;
}
