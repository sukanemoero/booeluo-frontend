import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { safeError } from '../../core/errors.ts';
import { Link } from '../../shared/navigation.tsx';
import { Badge, Notice, PageHeader } from '../../shared/ui/common.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import type { ConnectionAPI, ConnectionAction, ConnectionSnapshot, ProfileSummary, ProbeState } from './contract.ts';
import './connection.css';

type Command = ConnectionAction extends infer A ? A extends ConnectionAction ? Omit<A, 'expectedRevision'> : never : never;
const probeLabels: Record<ProbeState, string> = { accepted: '已取得有效回應', denied: '認證／權限遭拒', unavailable: '無法連線', invalid_response: '回應不符', not_configured: '未配置' };

function ProfileEditor({ profile, busy, onSave, onCancel }: { profile: ProfileSummary | null; busy: boolean; onSave: (action: Command) => void; onCancel: () => void }) {
  const form = useRef<HTMLFormElement>(null);
  const [url, setUrl] = useState(profile?.url ?? 'http://127.0.0.1:46273');
  const [removeAdmin, setRemoveAdmin] = useState(false);
  const changed = !!profile && url !== profile.url;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const el = form.current;
    if (busy || !el) return;
    const fields = new FormData(el);
    const name = String(fields.get('name') ?? '');
    const clientToken = String(fields.get('client') ?? '').trim() || null;
    const adminToken = removeAdmin ? null : String(fields.get('admin') ?? '').trim() || null;
    for (const key of ['client', 'admin']) {
      const field = el.elements.namedItem(key);
      if (field instanceof HTMLInputElement) field.value = '';
    }
    onSave({ action: 'save', id: profile?.id ?? null, name, url, clientToken, adminToken, removeAdmin });
  }
  return <form ref={form} onSubmit={submit} className="panel panel-body connection-editor" autoComplete="off">
    <h2>{profile ? '編輯連線' : '新增連線'}</h2>
    <label>名稱<input name="name" defaultValue={profile?.name ?? ''} maxLength={80} required /></label>
    <label>Backend URL<input name="url" value={url} onChange={e=>setUrl(e.target.value)} maxLength={40} required /></label>
    <p className="muted small">目前只允許明確的 HTTP numeric loopback 位址與 Port。遠端伺服器需使用可信任的 SSH tunnel。</p>
    <label>Client Token<input name="client" type="password" autoComplete="new-password" maxLength={1024} required={!profile || changed} placeholder={profile && !changed ? '已配置；留空保留原值' : '輸入或貼上 Token'} /></label>
    <label>Admin Token（選填）<input name="admin" type="password" autoComplete="new-password" maxLength={1024} disabled={removeAdmin} placeholder={profile?.adminConfigured && !changed ? '已配置；留空保留原值' : '尚未配置'} /></label>
    {profile?.adminConfigured && !changed && <label className="checkbox-label"><input type="checkbox" checked={removeAdmin} onChange={e=>setRemoveAdmin(e.target.checked)} />移除 Admin Token</label>}
    {changed && <Notice>目的地已變更；必須重新輸入 Client Token。未重新輸入的 Admin Token 不會沿用。</Notice>}
    <div className="button-row"><button type="submit" className="button primary" disabled={busy}>加密儲存</button><button type="button" className="button" onClick={onCancel} disabled={busy}>取消</button></div>
  </form>;
}

export function ConnectionPage({ api }: { api: ConnectionAPI | null }) {
  const [snapshot, setSnapshot] = useState<ConnectionSnapshot | null>(null);
  const [editor, setEditor] = useState<ProfileSummary | 'new' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [importName, setImportName] = useState('Local Server');
  const pending = useRef(false);
  const alive = useRef(false);
  const serial = useRef(0);
  useEffect(() => {
    alive.current = true;
    const id = ++serial.current;
    if (api) void api.read().then(value => { if (alive.current && serial.current === id) setSnapshot(value); }, e => { if (alive.current && serial.current === id) setError(safeError(e).message); });
    return () => { alive.current = false; ++serial.current; };
  }, [api]);
  async function refresh() {
    if (!api || pending.current) return;
    pending.current = true; setBusy(true); setError(''); setMessage('');
    const id = ++serial.current;
    try { const next = await api.read(); if (alive.current && serial.current === id) { setSnapshot(next); if (next.state !== 'unlocked') setEditor(null); } }
    catch (e) { if (alive.current && serial.current === id) { setSnapshot(null); setError(safeError(e).message); } }
    finally { pending.current = false; if (alive.current && serial.current === id) setBusy(false); }
  }
  async function run(action: Command) {
    if (!api || !snapshot || pending.current) return;
    pending.current = true; setBusy(true); setError(''); setMessage('');
    const id = ++serial.current;
    try {
      const next = await api.mutate({ ...action, expectedRevision: snapshot.revision });
      if (alive.current && serial.current === id) {
        setSnapshot(next);
        if (action.action === 'save' || next.state !== 'unlocked') setEditor(null);
        setMessage(action.action === 'test' ? '已取得本次非破壞性探測結果。' : '已讀取操作後的設定狀態。');
      }
    } catch (e) {
      if (alive.current && serial.current === id) {
        setError(safeError(e).message + ' 請重新讀取狀態，不要直接重送。');
        setSnapshot(null); setEditor(null);
      }
    } finally { pending.current = false; if (alive.current && serial.current === id) setBusy(false); }
  }
  const enabled = !!snapshot && !busy && snapshot.state === 'unlocked';
  const confirm = (text: string, action: Command) => { if (window.confirm(text)) void run(action); };
  return <div className="connection-workspace">
    <Link href="/system" className="text-link">← Server Status</Link>
    <PageHeader eyebrow="SYSTEM / CONNECTION" title="Connection Settings" description="管理本機 Backend 連線、憑證及加密儲存。" action={<button className="button" type="button" disabled={!api || busy} onClick={()=>void refresh()}><Icon name="refresh" />重新讀取</button>} />
    {!api ? <Notice>目前未啟用 Managed Vault。可在可信任的本機終端依 docs/configuration.md 配置相同版本的 age 與 age-keygen（1.3.2 或 1.4.0）及 Vault 金鑰來源（手動密碼、系統鑰匙圈或受保護的 Secret File），再使用 --live 啟動。原本 Offline Mode 與 YAML 連線不受影響。</Notice> : <>
      {error && <p role="alert" className="notice">{error}</p>}
      {message && <p role="status">{message}</p>}
      {!snapshot && !error && <p role="status">正在讀取本機加密儲存狀態…</p>}
      {snapshot && <>
        <section className="panel panel-body">
          <div className="connection-section-heading"><h2><Icon name="shield" />Credential Vault</h2><Badge tone={snapshot.state === 'unlocked' ? 'good' : 'neutral'}>{snapshot.state === 'unlocked' ? '已解鎖' : snapshot.state === 'locked' ? '已鎖定' : '尚未初始化'}</Badge></div>
          <p>age / ML-KEM-768 + X25519。Token 不會由 API 讀回，也不會保存於瀏覽器。</p>
          <p><strong>解鎖方式：</strong>{snapshot.keyProvider === 'secret-service' ? 'Automatic Unlock / 系統鑰匙圈' : snapshot.keyProvider === 'secret-file' ? 'Automatic Unlock / Secret File' : 'Manual Unlock / 私鑰密碼'}</p>
          <p className="muted small">金鑰來源由本機啟動設定選擇；首次配置、遷移與金鑰備份須在可信任的本機終端進行。</p>
          {snapshot.recoveryRequired && <Notice>儲存結果不明或寫入失敗。已停止後端請求，請停止 Gateway、檢查原始加密檔並從終端重新啟動。</Notice>}
          {snapshot.state === 'uninitialized' && <button className="button primary" disabled={busy} onClick={()=>void run({ action: 'initialize' })}>初始化 Vault</button>}
          {snapshot.state === 'unlocked' && <button className="button" disabled={busy} onClick={()=>confirm('鎖定將阻止新的受保護請求。已送出的請求可能已受理；須從終端重啟才能解鎖。確定？', { action: 'lock' })}>鎖定 Vault</button>}
          {snapshot.state === 'locked' && <Notice>請停止 Gateway 並從可信任的本機環境重新啟動。{snapshot.keyProvider === 'passphrase' ? '輸入 age 私鑰密碼。' : snapshot.keyProvider === 'secret-service' ? '確保系統鑰匙圈已解鎖。' : '確保受保護的 Secret File 已掛載。'}</Notice>}
          {snapshot.restartRequired && <Notice>設定已保存或 Vault 已鎖定。請先停止本機上傳派送、確認收據並關閉舊分頁，再重啟 Gateway；重新整理頁面不會切換伺服器。</Notice>}
        </section>
        {snapshot.state === 'unlocked' && <>
          <section className="panel panel-body">
            <div className="connection-section-heading"><h2>Connection Profiles</h2><button className="button primary" disabled={!enabled || snapshot.profiles.length >= 16} onClick={()=>setEditor('new')}>新增連線</button></div>
            <p className="muted small">可保存多組連線，同一啟動程序只使用原先選定的 Profile。切換須重啟；替換或移除本次連線的憑證將停止新的後端請求，直到重啟。</p>
            {!snapshot.profiles.length && <p>尚無已保存的連線。</p>}
            {snapshot.profiles.map(p=><article className="connection-profile" key={p.id}>
              <div className="connection-section-heading"><h3><Icon name="server" />{p.name}</h3><div className="button-row">{snapshot.runningId===p.id && <Badge tone="good">本次連線</Badge>}{snapshot.activeId===p.id && <Badge tone="neutral">下次啟動</Badge>}</div></div>
              <p><code>{p.url}</code></p><p className="muted small">Client Token：{p.clientConfigured?'已配置':'未配置'}　Admin Token：{p.adminConfigured?'已配置':'未配置'}</p>
              <div className="button-row">
                <button className="button" disabled={!enabled} onClick={()=>setEditor(p)}>編輯憑證</button>
                <button className="button" disabled={!enabled} onClick={()=>confirm('將使用這組設定的 Token，對指定的本機位址執行唯讀認證探測。確定？',{action:'test',id:p.id})}>測試連線</button>
                <button className="button" disabled={!enabled || snapshot.activeId===p.id} onClick={()=>confirm('選為下次啟動的連線，不會即時切換目前 Gateway。確定？',{action:'select',id:p.id})}>選為下次連線</button>
                <button className="button" disabled={!enabled} onClick={()=>confirm('移除這組已保存的連線？若為本次連線，將停止新的後端請求。此操作不會刪除後端資料或撤銷後端 Token。',{action:'remove',id:p.id})}>移除</button>
              </div>
              {snapshot.probe?.id===p.id && <dl className="connection-probe"><dt>Health</dt><dd>{probeLabels[snapshot.probe.health]}</dd><dt>Client</dt><dd>{probeLabels[snapshot.probe.client]}</dd><dt>Admin</dt><dd>{probeLabels[snapshot.probe.admin]}</dd></dl>}
            </article>)}
            {snapshot.activeId!==null && <button className="button" disabled={!enabled} onClick={()=>confirm('下次啟動將不選擇任何後端；不會刪除已儲存的連線。確定？',{action:'select',id:null})}>取消下次連線選擇</button>}
          </section>
          {editor!==null && <ProfileEditor key={editor==='new'?'new':editor.id} profile={editor==='new'?null:editor} busy={busy} onSave={a=>void run(a)} onCancel={()=>setEditor(null)} />}
          {snapshot.legacyAvailable && <section className="panel panel-body"><h2>匯入既有 YAML 連線</h2><p>只會讀取啟動時已配置的固定 Token 檔案，不接受任意伺服器檔案路徑，也不會刪除原檔或自動啟用。</p><label>名稱<input value={importName} maxLength={80} onChange={e=>setImportName(e.target.value)} /></label><button className="button" disabled={!enabled || !importName.trim() || snapshot.profiles.length>=16} onClick={()=>confirm('匯入既有連線及憑證至加密 Vault？',{action:'importLegacy',name:importName})}>匯入</button></section>}
        </>}
      </>}
    </>}
    <section className="panel panel-body"><h2>Security / Backup &amp; Recovery</h2><p>金鑰輪替、備份、加密私鑰匯出及還原由本機 CLI 管理。參考 docs/configuration.md 的 Managed connection vault 章節。</p><p className="muted small">管理寫入仍需原有 shell opt-in 及後端授權。PQC 保護靜態資料，不代表網路傳輸或已解鎖程序具備相同保護。</p></section>
  </div>;
}
