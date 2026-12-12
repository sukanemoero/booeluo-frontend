import { useState } from 'react';
import type { GraphAPI, Neighborhood } from '../graph/index.ts';
import type { ReviewAPI,EntityChange } from './contract.ts';
import { useExplicitRead } from '../../shared/ui/useExplicitRead.ts';
import { useConfirmedMutation } from '../../shared/ui/useConfirmedMutation.ts';
import { AppError } from '../../core/errors.ts';
const uuid=(s:string)=>/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);
const center=(g:Neighborhood)=>g.nodes.find(n=>n.id===g.center);
const eligible=(g:Neighborhood)=>{const n=center(g);return !!n&&n.kind!=='image'&&['candidate','confirmed'].includes(n.status);};
export function EntityManagement({api,graph,writable,onChanged}:{api:ReviewAPI;graph:GraphAPI;writable:boolean;onChanged:()=>void}) {
  const [mode,setMode]=useState<'merge'|'split'>('merge'),[from,setFrom]=useState(''),[into,setInto]=useState(''),[name,setName]=useState(''),[edges,setEdges]=useState<string[]>([]),[note,setNote]=useState(''),[confirm,setConfirm]=useState(false);
  const read=useExplicitRead<{source:Neighborhood;target:Neighborhood|null}>();
  const mutation=useConfirmedMutation<EntityChange>();
  const preview=read.state.phase==='ready'?read.state.data:null;
  const disabled=mutation.busy||mutation.locked;
  const valid=uuid(from.trim())&&(mode==='split'||(uuid(into.trim())&&from.trim().toLowerCase()!==into.trim().toLowerCase()));
  const canApply=!!preview&&eligible(preview.source)&&(mode==='merge'?!!preview.target&&eligible(preview.target)&&center(preview.source)?.kind===center(preview.target)?.kind:!!name.trim()&&edges.length>0);
  function reset(){setConfirm(false);setEdges([]);read.clear();}
  async function getPreview(ctx:Parameters<GraphAPI['getNeighborhood']>[2]) {
    const query={hops:1 as const,maxNodes:100,maxEdges:200};
    const source=await graph.getNeighborhood(from.trim().toLowerCase(),query,ctx);
    const target=mode==='merge'?await graph.getNeighborhood(into.trim().toLowerCase(),query,ctx):null;
    return {source,target};
  }
  async function apply(){
    if(!preview||!canApply||!writable||!confirm||disabled)return;
    setConfirm(false);
    await mutation.submit(true,async ctx=>{
      const current=await getPreview(ctx);
      if(JSON.stringify(current)!==JSON.stringify(preview))throw new AppError('conflict','關聯證據已變更，請重新查詢。');
      const result=mode==='merge'?await api.mergeEntities({from:current.source.center,into:current.target!.center,note},ctx):await api.splitEntity(current.source.center,{displayName:name.trim(),edgeIds:edges,note},ctx);
      if(!ctx.signal?.aborted){read.clear();setEdges([]);if(result.kind==='confirmed')onChanged();}
      return result;
    });
  }
  return <details className="panel panel-body"><summary>實體合併 / 拆分</summary><p>先以目前 Client 權限查閱來源與目標關聯。拆分只允許選取已讀取的關聯（最多 20 條）；不會猜測不可見別名或節點。</p>
    <fieldset disabled={disabled||!writable}><label>操作<select value={mode} onChange={e=>{setMode(e.target.value==='split'?'split':'merge');reset();}}><option value="merge">合併</option><option value="split">拆分</option></select></label>
      <label>來源 Node UUID<input value={from} maxLength={36} onChange={e=>{setFrom(e.target.value);reset();}}/></label>
      {mode==='merge'&&<label>保留目標 Node UUID<input value={into} maxLength={36} onChange={e=>{setInto(e.target.value);reset();}}/></label>}
      <button type="button" className="button" disabled={!valid||read.state.phase==='loading'} onClick={()=>{setConfirm(false);setEdges([]);void read.load(ctx=>getPreview(ctx));}}>核對節點與關聯</button>
      {read.state.phase==='error'&&<p role="alert">{read.state.message}</p>}
      {preview&&<><p>來源：{center(preview.source)?.displayName??preview.source.center} · {center(preview.source)?.kind} · {center(preview.source)?.status}</p>
        {preview.target&&<p>保留目標：{center(preview.target)?.displayName??preview.target.center} · {center(preview.target)?.kind} · {center(preview.target)?.status}</p>}
        {mode==='split'&&<><label>新實體名稱<input maxLength={256} value={name} onChange={e=>{setName(e.target.value);setConfirm(false);}}/></label>
          <p>{preview.source.truncated?'關聯結果已截斷；未顯示的關聯不會移動。':''}</p>
          {preview.source.edges.filter(e=>e.from===preview.source.center||e.to===preview.source.center).map(e=><label key={e.id}><input type="checkbox" checked={edges.includes(e.id)} disabled={!edges.includes(e.id)&&edges.length>=20} onChange={ev=>{setEdges(v=>ev.target.checked?[...v,e.id]:v.filter(x=>x!==e.id));setConfirm(false);}}/>{e.relation} · {e.id} · {e.status}</label>)}</>}
        <label>備註<input maxLength={512} value={note} onChange={e=>{setNote(e.target.value);setConfirm(false);}}/></label>
        <label><input type="checkbox" checked={confirm} disabled={!canApply} onChange={e=>setConfirm(e.target.checked)}/>確認影響上述實體與所選關聯，提交一次</label>
        <button type="button" className="button primary" disabled={!canApply||!confirm} onClick={()=>void apply()}>{mode==='merge'?'確認合併':'確認拆分'}</button>
      </>}
    </fieldset>
    {!writable&&<p>請先讀取審核清單並確認管理寫入權限。</p>}
    {mutation.message&&<p role="status">{mutation.message}</p>}{mutation.result&&<p>Entity: {mutation.result.entityId} · History: {mutation.result.changeId}</p>}
  </details>;
}
