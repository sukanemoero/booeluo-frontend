import { useEffect, useRef, useState } from 'react';
import { safeError } from '../../core/errors.ts';
import type { ConnectionState } from '../../core/contracts.ts';
import { Link } from '../../shared/navigation.tsx';
import { Notice, PageHeader, Loading } from '../../shared/ui/common.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import { ConfirmDialog } from '../../shared/ui/ConfirmDialog.tsx';
import type { ConnectionAPI, ConnectionAction, ConnectionSnapshot, ProfileSummary } from './contract.ts';
import { ActiveConnection } from './ActiveConnection.tsx';
import { ProfileList } from './ProfileList.tsx';
import { ProfileEditorDialog } from './ProfileEditorDialog.tsx';
import { VaultPanel, RecoveryPanel } from './VaultPanel.tsx';
import './connection.css';

type Command = ConnectionAction extends infer A ? A extends ConnectionAction ? Omit<A,'expectedRevision'> : never : never;
type Intent = { title:string; description:string; label:string; action:Command; revision:number|null; target:ProfileSummary|null; dangerous:boolean };
const errorLabels: Record<string,string> = {
  invalid_backend_endpoint:'Backend URL 不符合規格。請輸入不含路徑、帳密或查詢參數的 HTTP／HTTPS Endpoint。',
  endpoint_https_required:'內網與遠端 Endpoint 必須使用 HTTPS。',
  endpoint_address_blocked:'此目的地被安全政策阻擋。',
  endpoint_loopback_unavailable:'Gateway 無法透過隔離網路存取主機 Loopback。請選用 Host Networking 或 HTTPS Endpoint。',
  endpoint_container_network_required:'容器別名需要對應的專用 Backend 網路。',
  invalid_private_ca:'請提供有效的單一 PEM CA 憑證。',
  connection_client_token_required:'目的地或信任設定已變更，請重新輸入 Client Token。',
  connection_vault_capacity:'加密 Vault 已達資料容量限制。',
};
export function ConnectionPage({ api,getApplyBlock,health='unknown',checking=false,checkedAt=null }: {
  api:ConnectionAPI|null; getApplyBlock:()=>string|null; health?:ConnectionState; checking?:boolean; checkedAt?:string|null;
}) {
  const [snapshot,setSnapshot]=useState<ConnectionSnapshot|null>(null);
  const [editor,setEditor]=useState<ProfileSummary|'new'|null>(null);
  const [intent,setIntent]=useState<Intent|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [editorError,setEditorError]=useState('');
  const [message,setMessage]=useState('');
  const [importName,setImportName]=useState('Local Server');
  const [reconciled,setReconciled]=useState(false);
  const [applied,setApplied]=useState(false);
  const pending=useRef(false),alive=useRef(false),serial=useRef(0);
  useEffect(()=>{
    alive.current=true;
    const id=++serial.current;
    if(api) void api.read().then(value=>{if(alive.current&&serial.current===id)setSnapshot(value);},e=>{if(alive.current&&serial.current===id)setError(safeError(e).message);});
    return()=>{alive.current=false;++serial.current;};
  },[api]);
  async function refresh(){
    if(!api||pending.current||applied)return;
    pending.current=true;setBusy(true);setError('');setMessage('');setIntent(null);setEditor(null);
    const id=++serial.current;
    try{const next=await api.read();if(alive.current&&serial.current===id){setSnapshot(next);setReconciled(false);}}
    catch(e){if(alive.current&&serial.current===id){setSnapshot(null);setError(safeError(e).message);}}
    finally{pending.current=false;if(alive.current&&serial.current===id)setBusy(false);}
  }
  async function run(action:Command){
    if(!api||!snapshot||pending.current||applied)return;
    if(action.action==='apply'){
      const block=getApplyBlock();if(block){setError(block);return;}
    }
    pending.current=true;setBusy(true);setError('');setEditorError('');setMessage('');
    const id=++serial.current;
    try{
      const next=await api.mutate({...action,expectedRevision:snapshot.revision});
      if(!alive.current||serial.current!==id)return;
      setSnapshot(next);setReconciled(false);
      if(action.action==='apply'){
        setApplied(true);
        const block=getApplyBlock();
        if(block){setError('連線已套用，但此分頁尚有本機資料；暫不重新載入。'+block+' 請保留原分頁並確認原伺服器資料。');return;}
        window.location.reload();return;
      }
      if(action.action==='save'||next.state!=='unlocked')setEditor(null);
      if(action.action==='save')setMessage('連線設定已加密保存。');
      else if(action.action==='remove')setMessage('已移除連線設定。');
      else if(action.action==='initialize')setMessage('Vault 已初始化。');
      else if(action.action==='lock')setMessage('Vault 已鎖定。');
      else if(action.action==='importLegacy')setMessage('既有連線已匯入。');
    }catch(e){
      if(alive.current&&serial.current===id){
        const observed=safeError(e);
        const detail=(observed.backendCode&&errorLabels[observed.backendCode])||observed.message;
        // A definitive input rejection cannot have committed. Preserve only
        // the nonsecret editor fields; never reuse an entered token.
        if(action.action==='save'&&observed.code==='validation'){setEditorError(detail);}
        else{setError(detail+' 請重新讀取狀態，不要直接重送。');setSnapshot(null);setEditor(null);}
      }
    }finally{pending.current=false;if(alive.current&&serial.current===id)setBusy(false);}
  }
  const enabled=!!snapshot&&!busy&&!applied&&snapshot.state==='unlocked'&&!snapshot.recoveryRequired;
  const canApply=enabled&&snapshot.activeWrites===0&&(!snapshot.uncertainWrites||reconciled)&&editor===null;
  const active=snapshot?.profiles.find(p=>p.id===(snapshot.runningId??snapshot.activeId))??null;
  function ask(action:Command,title:string,description:string,label:string,target:ProfileSummary|null=null,dangerous=false){
    if(!snapshot||pending.current||applied||intent)return;
    setIntent({action,title,description,label,target,dangerous,revision:snapshot.revision});
  }
  function apply(id:string|null){
    if(!snapshot||!canApply)return;
    const block=getApplyBlock();if(block){setError(block);return;}
    const profile=snapshot.profiles.find(p=>p.id===id)??null;
    ask({action:'apply',id,reconciled},id===null?'中斷連線':'套用連線',
      '確認其他分頁沒有待送出檔案、未確認收據或未完成的寫入，且已保存所需資料。套用後本分頁會重新載入；舊分頁不能向新的 Backend 發送請求。',id===null?'中斷連線':'套用並重新連線',profile??active,id===null);
  }
  function test(id:string){
    if(!enabled)return;
    ask({action:'test',id},'測試連線','將對此 Endpoint 進行唯讀健康及認證探測。健康檢查通過後才會使用已儲存的 Token；不會修改後端資料。','開始測試',snapshot?.profiles.find(p=>p.id===id)??null);
  }
  function remove(id:string){
    if(!enabled)return;
    ask({action:'remove',id},'移除連線','若為目前生效的連線，將停止新的後端請求。此操作不會刪除後端資料或撤銷後端 Token。','移除連線',snapshot?.profiles.find(p=>p.id===id)??null,true);
  }
  function edit(p:ProfileSummary|'new'){if(enabled){setEditorError('');setEditor(p);}}
  function confirm(){
    if(!intent||pending.current||!snapshot||snapshot.revision!==intent.revision||applied){setIntent(null);return;}
    const action=intent.action;
    setIntent(null);
    if(action.action==='apply'&&(snapshot.activeWrites>0||snapshot.uncertainWrites&&!reconciled)){setError('尚有未完成或待確認的寫入，暫不能切換連線。');return;}
    void run(action);
  }
  return <div className="connection-workspace">
    <Link href="/system" className="text-link">← Server Status</Link>
    <PageHeader eyebrow="SYSTEM / CONNECTION" title="Connection Settings" description="管理 Backend 連線與安全性。" action={<button className="button" type="button" disabled={!api||busy||applied||!!intent||editor!==null} onClick={()=>void refresh()}><Icon name="refresh"/>重新讀取</button>}/>
    {!api?<Notice>目前未啟用 Managed Vault。請依部署指南初始化或匯入 Vault 並選用 Live Mode。原生 Offline Mode 與既有 YAML 連線不受影響。</Notice>:<>
      {error&&<div role="alert" className="connection-error">{error}</div>}
      {message&&<p role="status" className="connection-feedback"><Icon name="check"/>{message}</p>}
      {busy&&!editor&&<p role="status" className="connection-feedback"><span className="spinner"/>操作進行中…</p>}
      {applied&&<Notice>新連線已套用；本分頁仍屬舊工作區。保留必要資料後再重新載入，切勿重送舊請求。</Notice>}
      {!snapshot&&!error&&<Loading primary/>}
      {snapshot&&<>
        {snapshot.recoveryRequired&&<Notice>儲存結果不明或寫入失敗。已停止後端請求，請停止 Gateway、檢查加密資料庫與備份並從終端重新啟動。</Notice>}
        {snapshot.state==='unlocked'&&<>
          <ActiveConnection snapshot={snapshot} profile={active} health={applied?'unknown':health} checking={!applied&&checking} checkedAt={applied?null:checkedAt} enabled={enabled} canApply={canApply} onEdit={edit} onTest={test} onApply={apply} onDisconnect={()=>apply(null)}/>
          {snapshot.applyRequired&&<Notice>設定已保存，尚未套用。請選擇「套用並重新連線」。</Notice>}
          {snapshot.activeWrites>0&&<Notice>仍有進行中的寫入／提交請求。完成後請重新讀取狀態。</Notice>}
          {snapshot.uncertainWrites&&<label className="checkbox-label connection-reconcile"><input type="checkbox" checked={reconciled} disabled={!enabled} onChange={e=>setReconciled(e.target.checked)}/>我已在原伺服器確認所有結果未知的寫入及收據；允許套用連線。</label>}
          <ProfileList snapshot={snapshot} enabled={enabled} canApply={canApply} activeCardId={active?.id??null} onAdd={()=>edit('new')} onEdit={edit} onTest={test} onApply={apply} onRemove={remove}/>
          {!active&&(snapshot.activeId!==null||snapshot.runningId!==null||snapshot.applyRequired)&&<button type="button" className="button" disabled={!canApply} onClick={()=>apply(null)}>中斷連線</button>}
        </>}
        <VaultPanel snapshot={snapshot} busy={busy||applied} onInit={()=>void run({action:'initialize'})} onLock={()=>ask({action:'lock'},'鎖定 Vault','鎖定將阻止新的受保護請求。已送出的請求可能已受理；須從可信任的終端重新啟動才能解鎖。','鎖定 Vault',null,true)}/>
        {snapshot.state==='unlocked'&&snapshot.legacyAvailable&&<details className="panel connection-vault"><summary><span className="connection-profile-icon"><Icon name="folder"/></span><span className="connection-vault-label"><strong>匯入既有 YAML 連線</strong><span className="muted small">保留原檔案，不自動啟用</span></span><Icon name="chevron" className="connection-disclosure-chevron"/></summary><div className="connection-vault-body"><p>只讀取啟動時已配置的固定 Token 檔案。</p><label>名稱<input value={importName} maxLength={80} onChange={e=>setImportName(e.target.value)} disabled={!enabled}/></label><button className="button" disabled={!enabled||!importName.trim()||snapshot.profiles.length>=16} onClick={()=>ask({action:'importLegacy',name:importName},'匯入既有連線','將既有連線與憑證匯入加密 Vault，不會修改原始檔案。','匯入')}>匯入</button></div></details>}
        <p className="connection-network-note muted small">Gateway 網路：{snapshot.networkMode==='host'?'主機網路':snapshot.networkMode==='bridge'?'隔離網路':snapshot.networkMode==='native'?'原生主機':'已停用'} · 連線設定不修改容器基礎設施。</p>
        {editor!==null&&snapshot.state==='unlocked'&&<ProfileEditorDialog key={editor==='new'?'new':editor.id} profile={editor==='new'?null:editor} networkMode={snapshot.networkMode} busy={busy} error={editorError} onSave={a=>void run(a)} onCancel={()=>{setEditor(null);setEditorError('');}}/>}
        {intent&&<ConfirmDialog title={intent.title} description={intent.description} confirmLabel={intent.label} dangerous={intent.dangerous} busy={busy} onDismiss={()=>setIntent(null)} onConfirm={confirm} target={intent.target?<><strong>{intent.target.name}</strong><code>{intent.target.url}</code></>:null}/>}
      </>}
    </>}
    <RecoveryPanel/>
  </div>;
}
