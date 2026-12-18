import { useState } from 'react';
import type { Job } from './contract.ts';
import { canReconcileStorage,canRefreshMetadata,type JobMaintenanceAPI } from './maintenance.ts';
import { useConfirmedMutation } from '../../shared/ui/useConfirmedMutation.ts';
import { useExplicitRead } from '../../shared/ui/useExplicitRead.ts';
import { Link } from '../../shared/navigation.tsx';
export function MaintenancePanel({api,job,adminWrites,blocked,onChanged}:{api:JobMaintenanceAPI;job:Job;adminWrites:()=>Promise<boolean>;blocked:boolean;onChanged:()=>void}) {
  const [choice,setChoice]=useState<'metadata'|'reconcile'|null>(null),[cursor,setCursor]=useState(''),[confirmed,setConfirmed]=useState(false);
  const access=useExplicitRead<boolean>(),mutation=useConfirmedMutation<Job>();
  const canMetadata=canRefreshMetadata(job),canReconcile=canReconcileStorage(job);
  const allowed=access.state.phase==='ready'&&access.state.data;
  const disabled=blocked||mutation.busy||mutation.locked;
  const current=cursor===job.cursor&&(choice==='metadata'?canMetadata:choice==='reconcile'?canReconcile&&allowed:false);
  function choose(kind:'metadata'|'reconcile'){setChoice(kind);setCursor(job.cursor);setConfirmed(false);}
  async function submit(){
    if(!choice||!confirmed||!current||disabled)return;
    const operation=choice;setChoice(null);setConfirmed(false);
    await mutation.submit(true,async ctx=>{
      const result=operation==='metadata'?await api.refreshMetadata(job,crypto.randomUUID(),ctx):await api.reconcileStorage(job,true,ctx);
      if(!ctx.signal?.aborted)onChanged();
      return result;
    });
  }
  return <section className="panel panel-body"><h3>儲存與來源 Metadata 復原</h3>
    <p>Metadata Refresh 僅重新讀取已儲存圖片的來源資料；Storage Reconcile 是獨立的管理員復原流程。</p>
    <div className="button-row"><button className="button" type="button" disabled={disabled||!canMetadata} onClick={()=>choose('metadata')}>重新讀取來源 Metadata</button>
      <button className="button" type="button" disabled={disabled||!canReconcile||access.state.phase==='loading'} onClick={()=>void access.load(()=>adminWrites())}>確認管理權限</button>
      <button className="button" type="button" disabled={disabled||!canReconcile||!allowed} onClick={()=>choose('reconcile')}>Storage Reconcile</button></div>
    {!canMetadata&&<p className="small muted">Metadata Refresh 只支援已儲存的 p1-storage-v1/v2 任務。</p>}
    {!canReconcile&&<p className="small muted">只有具備待查證儲存狀態且 ingestion 已終止的非取消任務可提出對帳。</p>}
    {access.state.phase==='error'&&<p role="alert">{access.state.message}</p>}{access.state.phase==='ready'&&!allowed&&<p>本機管理寫入未開放。</p>}
    {choice&&<div className="operations-confirm"><p>{choice==='reconcile'?'後端先查找既有 Post；找不到時可能有限次重送相同 bytes，可能建立重複 Post。':'建立獨立 Metadata 工作，不重新上傳或修改原圖。'}</p>
      {!current&&<p>狀態已改變，請重新選擇操作。</p>}
      <label><input type="checkbox" checked={confirmed} disabled={disabled||!current} onChange={e=>setConfirmed(e.target.checked)}/>我已理解並確認提交一次</label>
      <button className="button primary" type="button" disabled={disabled||!current||!confirmed} onClick={()=>void submit()}>提交</button><button className="button" type="button" onClick={()=>setChoice(null)}>取消</button></div>}
    {mutation.message&&<p role="status">{mutation.message}</p>}
    {mutation.result&&<p><Link href={'/jobs/'+mutation.result.id}>查看後端回傳任務</Link> · {mutation.result.state}（受理不代表完成）</p>}
  </section>;
}
