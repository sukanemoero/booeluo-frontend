import { useState } from 'react';
import type { GraphAPI,SimilarityGeneration } from './contract.ts';
import type { KnowledgeSpace } from '../../core/knowledge-spaces.ts';
import { useConfirmedMutation } from '../../shared/ui/useConfirmedMutation.ts';
import { useExplicitRead } from '../../shared/ui/useExplicitRead.ts';
export function SimilarityRebuild({api,adminWrites,onRebuilt}:{api:GraphAPI;adminWrites:()=>Promise<boolean>;onRebuilt:()=>void}) {
  const [space,setSpace]=useState(''),[k,setK]=useState('10'),[confirmed,setConfirmed]=useState(false);
  const read=useExplicitRead<{spaces:readonly KnowledgeSpace[];writable:boolean}>();
  const mutation=useConfirmedMutation<SimilarityGeneration>();
  const catalog=read.state.phase==='ready'?read.state.data:null;
  const valid=catalog?.spaces.some(s=>s.id===space)&&/^[1-9][0-9]?$/.test(k)&&Number(k)<=50;
  const disabled=mutation.busy||mutation.locked;
  return <details className="panel panel-body"><summary>重建相似關聯（管理員）</summary><p>啟用新的有向 top-K generation，原 generation 退役；人工關聯不受影響。相似關聯不是身分判定。</p>
    <button type="button" className="button" disabled={disabled||read.state.phase==='loading'} onClick={()=>{setConfirmed(false);setSpace('');void read.load(async ctx=>({spaces:await api.listSpaces(ctx),writable:await adminWrites()}));}}>讀取向量空間及權限</button>
    {read.state.phase==='error'&&<p role="alert">{read.state.message}</p>}
    {catalog&&<fieldset disabled={disabled||!catalog.writable}><label>空間<select value={space} onChange={e=>{setSpace(e.target.value);setConfirmed(false);}}><option value="">請選擇</option>{catalog.spaces.map(s=><option key={s.id}>{s.id}</option>)}</select></label><label>Top K<input type="number" min={1} max={50} value={k} onChange={e=>{setK(e.target.value);setConfirmed(false);}}/></label>
      <label><input type="checkbox" checked={confirmed} disabled={!valid} onChange={e=>setConfirmed(e.target.checked)}/>確認啟用新 generation</label>
      <button type="button" className="button primary" disabled={!valid||!confirmed} onClick={()=>{setConfirmed(false);void mutation.submit(true,async ctx=>{const result=await api.rebuildSimilarity(space,Number(k),ctx);if(result.kind==='confirmed'&&!ctx.signal?.aborted)onRebuilt();return result;});}}>重建相似關聯</button>
    </fieldset>}
    {catalog&&!catalog.writable&&<p>本機管理寫入未開放。</p>}{mutation.message&&<p role="status">{mutation.message}</p>}{mutation.result&&<p>Generation: {mutation.result.generationId} · {mutation.result.edgeCount} edges</p>}
  </details>;
}
