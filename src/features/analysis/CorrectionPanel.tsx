import { useState } from 'react';
import type { KnowledgeCorrectionAPI,CorrectionTarget,CorrectionReport,HumanCorrection } from './corrections.ts';
import { useExplicitRead } from '../../shared/ui/useExplicitRead.ts';
import { useConfirmedMutation } from '../../shared/ui/useConfirmedMutation.ts';
export function CorrectionPanel({api,target,reload}:{api:KnowledgeCorrectionAPI;target:CorrectionTarget;reload:()=>void}) {
  const [kind,setKind]=useState<'tag'|'caption'|'rebuild'>('tag'),[tag,setTag]=useState(''),[namespace,setNamespace]=useState('general'),[action,setAction]=useState<'assert'|'reject'>('assert'),[caption,setCaption]=useState(''),[confirmed,setConfirmed]=useState(false);
  const access=useExplicitRead<boolean>(),mutation=useConfirmedMutation<CorrectionReport>();
  const allowed=access.state.phase==='ready'&&access.state.data;
  const disabled=mutation.busy||mutation.locked||mutation.result!==null;
  const valid=kind==='rebuild'||(kind==='tag'?!!tag.trim()&&!!namespace.trim():!!caption.trim());
  async function submit(){
    if(!allowed||!confirmed||!valid||disabled)return;
    setConfirmed(false);
    const correction:HumanCorrection=kind==='caption'?{kind:'caption',text:caption}:{kind:'tag',tag,namespace,action};
    await mutation.submit(true,ctx=>kind==='rebuild'?api.rebuild(target,ctx):api.correct(target,correction,ctx));
  }
  return <section className="panel panel-body"><h3>人工證據修正 / Snapshot Rebuild</h3><p>只對目前已儲存 Revision 寫入人工 Observation，保留來源與歷史。重建使用既有證據，不呼叫模型；明確停用本次重建的自動回寫。</p>
    <button className="button" type="button" disabled={disabled||access.state.phase==='loading'} onClick={()=>{setConfirmed(false);void access.load(async ctx=>{await api.check(target,ctx);return true;});}}>核對管理寫入與目前版本</button>
    {access.state.phase==='error'&&<p role="alert">{access.state.message}</p>}
    <fieldset disabled={!allowed||disabled}><label>操作<select value={kind} onChange={e=>{setKind(e.target.value as typeof kind);setConfirmed(false);}}><option value="tag">標籤證據</option><option value="caption">描述證據</option><option value="rebuild">重建 Snapshot</option></select></label>
      {kind==='tag'&&<><label>Tag<input maxLength={256} value={tag} onChange={e=>{setTag(e.target.value);setConfirmed(false);}}/></label><label>Namespace<input maxLength={64} value={namespace} onChange={e=>{setNamespace(e.target.value);setConfirmed(false);}}/></label><label>判定<select value={action} onChange={e=>{setAction(e.target.value==='reject'?'reject':'assert');setConfirmed(false);}}><option value="assert">確認</option><option value="reject">否決</option></select></label></>}
      {kind==='caption'&&<label>人工描述<textarea maxLength={1024} value={caption} onChange={e=>{setCaption(e.target.value);setConfirmed(false);}}/></label>}
      <label><input type="checkbox" checked={confirmed} disabled={!valid} onChange={e=>setConfirmed(e.target.checked)}/>我確認此資產、版本及修正內容；可能使依賴舊 Snapshot 的向量與關聯失效</label>
      <button className="button primary" type="button" disabled={!confirmed||!valid} onClick={()=>void submit()}>提交一次</button>
    </fieldset>
    {mutation.message&&<p role="status">{mutation.message}</p>}
    {mutation.result&&<>{mutation.result.observationId&&<p>人工 Observation: {mutation.result.observationId}</p>}{mutation.result.rebuild?<p>Snapshot {mutation.result.rebuild.snapshot.id} · version {mutation.result.rebuild.snapshot.version} · invalidated vectors {mutation.result.rebuild.invalidatedEmbeddings.length} · retired edges {mutation.result.rebuild.retiredEdges.length} · proposed reviews {mutation.result.rebuild.reviewItems.length}</p>:<p>Observation 已儲存，但 Snapshot 重建未完成；請重新讀取後使用獨立重建。</p>}</>}
    {(mutation.result||mutation.locked)&&<button type="button" className="button" onClick={reload}>重新讀取證據（不重送）</button>}
  </section>;
}
