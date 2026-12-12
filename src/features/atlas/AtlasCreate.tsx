import { useState } from 'react';
import type { AtlasAPI,AtlasProjection } from './contract.ts';
import type { KnowledgeSpace } from '../../core/knowledge-spaces.ts';
import { useExplicitRead } from '../../shared/ui/useExplicitRead.ts';
import { useConfirmedMutation } from '../../shared/ui/useConfirmedMutation.ts';
export function AtlasCreate({api,adminWrites,onCreated}:{api:AtlasAPI;adminWrites:()=>Promise<boolean>;onCreated:(p:AtlasProjection)=>void}) {
  const read=useExplicitRead<{spaces:readonly KnowledgeSpace[];writable:boolean}>();
  const mutation=useConfirmedMutation<AtlasProjection>();
  const [space,setSpace]=useState(''),[scopes,setScopes]=useState<KnowledgeSpace['scopes']>([]),[confirmed,setConfirmed]=useState(false);
  const catalog=read.state.phase==='ready'?read.state.data:null;
  const selected=catalog?.spaces.find(s=>s.id===space),disabled=mutation.busy||mutation.locked;
  async function create(){
    if(!selected||!catalog?.writable||!confirmed||disabled||!scopes.length)return;
    setConfirmed(false);
    await mutation.submit(true,async ctx=>{const result=await api.createProjection({spaceId:space,scopes},ctx);if(result.kind==='confirmed'&&!ctx.signal?.aborted)onCreated(result.value);return result;});
  }
  return <details className="panel panel-body"><summary>建立 / 重用 Atlas 投影（管理員）</summary><p>只使用已儲存向量。後端計算或重用 PCA 投影，不建立叢集，不主動呼叫模型。</p>
    <button type="button" className="button" disabled={disabled||read.state.phase==='loading'} onClick={()=>{setSpace('');setScopes([]);setConfirmed(false);void read.load(async ctx=>({spaces:await api.listSpaces(ctx),writable:await adminWrites()}));}}>讀取向量空間與管理權限</button>
    {read.state.phase==='error'&&<p role="alert">{read.state.message}</p>}
    {catalog&&<fieldset disabled={disabled||!catalog.writable}><label>向量空間<select value={space} onChange={e=>{setSpace(e.target.value);setScopes(catalog.spaces.find(s=>s.id===e.target.value)?.scopes??[]);setConfirmed(false);}}><option value="">請選擇</option>{catalog.spaces.map(s=><option key={s.id} value={s.id}>{s.id}</option>)}</select></label>
      {selected?.scopes.map(s=><label key={s}><input type="checkbox" checked={scopes.includes(s)} onChange={e=>{setScopes(v=>e.target.checked?[...v,s]:v.filter(x=>x!==s));setConfirmed(false);}}/>{s}</label>)}
      <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={!selected||!scopes.length}/>確認空間與 scope，提交一次</label>
      <button type="button" className="button primary" disabled={!confirmed||!selected||!scopes.length} onClick={()=>void create()}>建立投影</button></fieldset>}
    {catalog&&!catalog.writable&&<p>本機管理寫入未開放。</p>}{mutation.message&&<p role="status">{mutation.message}</p>}{mutation.result&&<p>Projection UUID: {mutation.result.id} · {mutation.result.status}</p>}
  </details>;
}
