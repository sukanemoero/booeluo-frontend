import { useState } from 'react';
import type { OperationsAPI } from './operations.ts';
import type { WritebackStatus } from './operations-model.ts';
import type { OperationsMaintenanceAPI,AssetLifecycle,WritebackPlan,WritebackRun,WritebackReconcile } from './maintenance.ts';
import { useExplicitRead } from '../../shared/ui/useExplicitRead.ts';
import { useConfirmedMutation } from '../../shared/ui/useConfirmedMutation.ts';
import type { MutationOutcome } from '../../core/contracts.ts';
type Report={kind:'plan';value:WritebackPlan}|{kind:'run';value:WritebackRun}|{kind:'reconcile';value:WritebackReconcile};
function wrap<T extends Report['kind']>(kind:T,outcome:MutationOutcome<Extract<Report,{kind:T}>['value']>):MutationOutcome<Report>{
  return outcome.kind==='ambiguous'?outcome:{kind:'confirmed',value:{kind,value:outcome.value} as Report};
}
const validId=(id:string)=>/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
export function WritebackExecution({api,operations}:{api:OperationsMaintenanceAPI;operations:OperationsAPI}) {
  const read=useExplicitRead<{policy:WritebackStatus;writable:boolean}>(),asset=useExplicitRead<AssetLifecycle>(),mutation=useConfirmedMutation<Report>();
  const [id,setId]=useState(''),[limit,setLimit]=useState('10'),[action,setAction]=useState<'plan'|'run'|'reconcile'>('plan'),[confirmed,setConfirmed]=useState(false);
  const data=read.state.phase==='ready'?read.state.data:null,detail=asset.state.phase==='ready'?asset.state.data:null;
  const validLimit=/^[1-9][0-9]?$/.test(limit)&&Number(limit)<=50;
  const eligible=!!data?.writable&&(action==='plan'?!!detail&&!detail.quarantined&&!detail.openIntent:validLimit&&(action!=='run'||data.policy.sendingAllowed));
  const disabled=mutation.busy||mutation.locked;
  function reload(){setConfirmed(false);void read.load(async ctx=>({policy:await operations.readWriteback(ctx),writable:await operations.readAdminWrites(ctx)}));}
  async function submit(){
    if(!data||!eligible||!confirmed||disabled)return;
    setConfirmed(false);
    await mutation.submit(true,async ctx=>{
      const outcome=action==='plan'&&detail?wrap('plan',await api.plan(detail,data.policy,ctx)):action==='run'?wrap('run',await api.run(Number(limit),data.policy,ctx)):wrap('reconcile',await api.reconcile(Number(limit),data.policy,ctx));
      if(!ctx.signal?.aborted)reload();
      return outcome;
    });
  }
  const report=mutation.result;
  return <section className="panel panel-body"><h2>Writeback 執行與對帳</h2><p>管理員明確操作。規劃依後端模式產生提案；送出只處理已核准項目並遵守後端 CAS 及安全政策。對帳只做 readback，不送出標籤變更。</p>
    <button type="button" className="button" disabled={mutation.busy||read.state.phase==='loading'} onClick={reload}>讀取目前回寫政策及權限</button>
    {read.state.phase==='error'&&<p role="alert">{read.state.message}</p>}
    {data&&<><p>Mode: {data.policy.mode} · Revision {data.policy.revision} · Sending allowed: {data.policy.sendingAllowed?'是':'否'}</p><p>管理寫入：{data.writable?'可嘗試':'未開放'}</p>
      <p><a className="button" href="/v1/writeback/export?format=json&amp;limit=100&amp;state=proposed%2Capproved" download="booeluo-writeback-proposals.json">匯出前 100 筆待審／已核准提案 JSON</a></p>
      <fieldset disabled={disabled||!data.writable}><label>操作<select value={action} onChange={e=>{setAction(e.target.value as 'plan'|'run'|'reconcile');setConfirmed(false);}}><option value="plan">規劃單一 Asset 提案</option><option value="run" disabled={!data.policy.sendingAllowed}>送出已核准提案</option><option value="reconcile">回寫對帳</option></select></label>
      {action==='plan'?<><label>Asset UUID<input maxLength={36} value={id} onChange={e=>{setId(e.target.value);setConfirmed(false);asset.clear();}}/></label><button className="button" type="button" disabled={!validId(id.trim())||asset.state.phase==='loading'} onClick={()=>{setConfirmed(false);void asset.load(ctx=>api.readAssetLifecycle(id.trim().toLowerCase(),ctx));}}>核對資產狀態</button>{asset.state.phase==='error'&&<p role="alert">{asset.state.message}</p>}{detail&&<p>{detail.id} · rev {detail.revision} · {detail.status}{detail.quarantined?' · 隔離':''}{detail.openIntent?' · 有刪除意圖':''}</p>}</>:<label>本次處理上限（1–50）<input type="number" min={1} max={50} value={limit} onChange={e=>{setLimit(e.target.value);setConfirmed(false);}}/></label>}
      <label><input type="checkbox" checked={confirmed} disabled={!eligible} onChange={e=>setConfirmed(e.target.checked)}/>我已核對政策與目標，確認送出一次</label><button type="button" className="button primary" disabled={!eligible||!confirmed} onClick={()=>void submit()}>確認執行</button></fieldset>
    </>}
    {mutation.message&&<p role="status">{mutation.message}</p>}
    {report?.kind==='plan'&&<><p>Mode: {report.value.mode} · persisted: {report.value.persisted?'yes':'no'} · {report.value.proposals.length} proposals</p><h4>規劃</h4><ul>{report.value.planned.map((p,i)=><li key={i}>{p.domain} · {p.op} · {p.tag}{p.autoApprove?' · auto approve':''}</li>)}</ul><h4>略過</h4><ul>{report.value.skipped.map((p,i)=><li key={i}>{p.tag} · {p.reason}</li>)}</ul></>}
    {report?.kind==='run'&&<><p>Posts {report.value.posts} · attempts {report.value.attempts} · blocked {report.value.blocked} · stale {report.value.stale} · superseded {report.value.superseded} · incidents {report.value.incidents}</p><ul>{report.value.outcomes.map(x=><li key={x.key}>{x.key}: {x.count}</li>)}</ul></>}
    {report?.kind==='reconcile'&&<p>Attempts {report.value.attempts} · settled {report.value.settled} · unreachable {report.value.unreachable} · posts checked {report.value.postsChecked} · external removals {report.value.externalRemovals} · incidents {report.value.incidents}</p>}
  </section>;
}
