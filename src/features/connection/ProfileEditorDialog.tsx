import { useRef, useState, type FormEvent } from 'react';
import { WorkspaceDialog } from '../../shared/ui/ConfirmDialog.tsx';
import { Notice } from '../../shared/ui/common.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import type { ConnectionAction, NetworkMode, ProfileSummary } from './contract.ts';

type Save = Omit<Extract<ConnectionAction, { action: 'save' }>, 'expectedRevision'>;
const presets = [
  ['本機','http://127.0.0.1:8080'], ['區域網路／VPN','https://192.168.1.100:8443'],
  ['遠端','https://api.example.com'], ['容器別名','http://booeluo-api:8080'],
] as const;
function comparable(value: string): string {
  try {
    const parsed = new URL(value.trim());
    if (parsed.hostname === 'localhost') parsed.hostname = '127.0.0.1';
    return parsed.origin;
  } catch { return value; }
}
export function ProfileEditorDialog({ profile, networkMode, busy, error, onSave, onCancel }: {
  profile: ProfileSummary | null; networkMode: NetworkMode; busy: boolean; error: string;
  onSave: (action: Save) => void; onCancel: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [url,setUrl] = useState(profile?.url ?? 'http://127.0.0.1:8080');
  const [removeAdmin,setRemoveAdmin] = useState(false);
  const [trust,setTrust] = useState<'system'|'private'>(profile?.privateCA ? 'private' : 'system');
  const [ca,setCA] = useState('');
  const secure = /^https:\/\//i.test(url);
  const caMode = secure ? trust : 'system';
  const endpointChanged = !!profile && comparable(url) !== profile.url;
  const changed = !!profile && (endpointChanged || (caMode === 'private') !== profile.privateCA || (caMode === 'private' && !!ca.trim()));
  const removeStoredAdmin = !changed && removeAdmin;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const el=form.current;
    if (!el || busy) return;
    const fields=new FormData(el);
    const clientToken=String(fields.get('client')??'').trim() || null;
    const adminToken=removeStoredAdmin ? null : String(fields.get('admin')??'').trim() || null;
    for(const key of ['client','admin']){
      const field=el.elements.namedItem(key);
      if(field instanceof HTMLInputElement) field.value='';
    }
    onSave({action:'save',id:profile?.id??null,name:String(fields.get('name')??''),url:url.trim(),clientToken,adminToken,
      removeAdmin:removeStoredAdmin,caMode,caPem:caMode==='private'?ca.trim()||null:null});
  }
  return <WorkspaceDialog title={profile ? '編輯連線' : '新增連線'} description="設定 Backend 位址與認證方式。切換伺服器不必重新部署。" icon="server" wide busy={busy} onDismiss={onCancel}>
    <form ref={form} onSubmit={submit} autoComplete="off" className="connection-editor">
      {error && <div role="alert" className="connection-error">{error}</div>}
      <label>連線名稱<input name="name" defaultValue={profile?.name??''} maxLength={80} required data-dialog-initial-focus disabled={busy} placeholder="My Backend"/></label>
      <div className="connection-presets" aria-label="Endpoint 快速填寫">{presets.map(([label,value])=><button key={label} type="button" className="button small-button" disabled={busy} onClick={()=>{setUrl(value);setRemoveAdmin(false);}}>{label}</button>)}</div>
      <label>Backend URL<input name="url" type="url" value={url} onChange={e=>{setUrl(e.target.value);setRemoveAdmin(false);}} maxLength={512} disabled={busy} required placeholder="https://api.example.com"/></label>
      {networkMode === 'bridge' && /^http:\/\/(?:127\.0\.0\.1|localhost)(?::|\/|$)/i.test(url) ? <p className="connection-diagnostic-hint">容器網路無法直接存取主機 Loopback。原生 Linux 可一次性設定 <code>./booeluo network host</code> 後重新啟動；遠端 HTTPS 不需要此步驟。</p> : <p className="muted small">本機允許 HTTP；內網、VPN 與遠端使用 HTTPS。僅填寫 Endpoint，不含 API 路徑或 Token。</p>}
      <label>Client Token<input name="client" type="password" autoComplete="new-password" maxLength={1024} required={!profile||changed} disabled={busy} placeholder={profile&&!changed?'已配置；留空保留原值':'輸入或貼上 Token'}/></label>
      <label>Admin Token <span className="muted small">（選填）</span><input name="admin" type="password" autoComplete="new-password" maxLength={1024} disabled={busy||removeStoredAdmin} placeholder={profile?.adminConfigured&&!changed?'已配置；留空保留原值':'尚未配置'}/></label>
      {profile?.adminConfigured&&!changed&&<label className="checkbox-label"><input type="checkbox" checked={removeAdmin} disabled={busy} onChange={e=>setRemoveAdmin(e.target.checked)}/>移除 Admin Token</label>}
      <details className="connection-advanced" open={profile?.privateCA ? true : undefined}>
        <summary><Icon name="settings"/>進階連線設定<Icon name="chevron" className="connection-disclosure-chevron"/></summary>
        {secure ? <div className="connection-advanced-body">
          <label>TLS 信任方式<select value={trust} disabled={busy} onChange={e=>setTrust(e.target.value==='private'?'private':'system')}><option value="system">系統 CA</option><option value="private">自訂私有 CA</option></select></label>
          {trust==='private'&&<label>CA 憑證（PEM）<textarea value={ca} onChange={e=>setCA(e.target.value)} rows={4} maxLength={4096} spellCheck={false} required={!profile?.privateCA||endpointChanged} disabled={busy} placeholder={profile?.privateCA&&!endpointChanged?'已配置；留空保留原憑證':'-----BEGIN CERTIFICATE-----'}/></label>}
          <p className="muted small">支援單一 CA 憑證，最多 4 KiB。不接受私鑰，也不提供停用 TLS 驗證的選項。</p>
        </div>:<p className="muted small connection-advanced-body">HTTP 不使用 TLS。請勿使用 HTTP 連線至遠端伺服器。</p>}
      </details>
      {changed&&<Notice>Endpoint 或信任設定已變更，必須重新輸入 Client Token。未重新輸入的 Admin Token 不會沿用。</Notice>}
      <footer className="workspace-dialog-actions"><button type="button" className="button" disabled={busy} onClick={onCancel}>取消</button><button type="submit" className="button primary" disabled={busy}><Icon name="shield"/>{busy?'儲存中…':'加密儲存'}</button></footer>
    </form>
  </WorkspaceDialog>;
}
