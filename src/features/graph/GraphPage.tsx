import { SimilarityRebuild } from './SimilarityRebuild.tsx';
import { useState } from 'react';
import type { GraphAPI, Neighborhood } from './contract.ts';
import { Link } from '../../shared/navigation.tsx';
import { useExplicitRead } from '../../shared/ui/useExplicitRead.ts';
const validId=(s:string)=>/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);
type Crumb = Readonly<{ id: string; label: string }>;
export function GraphPage({api, initialNode='',adminWrites}:{api:GraphAPI|null;initialNode?:string;adminWrites:()=>Promise<boolean>}) {
  const [id,setId]=useState(initialNode), [hops,setHops]=useState<1|2>(1);
  const [trail,setTrail]=useState<readonly Crumb[]>([]);
  const [relationFilter,setRelationFilter]=useState('');
  const read=useExplicitRead<Neighborhood>();
  function open(node:string, label?:string, pushHistory = true) {
    if(!api||!validId(node))return;
    if(pushHistory){
      setTrail(old=>{
        const idx=old.findIndex(c=>c.id===node);
        if(idx>=0)return old.slice(0,idx+1);
        return [...old,{id:node,label:label||node.slice(0,8)}];
      });
    }
    setId(node);
    void read.load(ctx=>api.getNeighborhood(node,{hops,maxNodes:100,maxEdges:200},ctx));
  }
  function back(){
    if(trail.length<=1)return;
    const prev=trail[trail.length-2]!;
    setTrail(old=>old.slice(0,-1));
    open(prev.id,prev.label,false);
  }
  const data=read.state.phase==='ready'?read.state.data:null;
  const relations=data?Array.from(new Set(data.edges.map(e=>e.relation))):[];
  const visibleEdges=data?data.edges.filter(e=>!relationFilter||e.relation===relationFilter):[];
  return <section className="panel panel-body"><h1>Knowledge Graph / 知識圖譜</h1><p>輸入已知 Node UUID 或由審核項目進入。僅顯示目前有權讀取的有限關聯；候選關聯不是確認身分。</p>
    {!api&&<p role="status">離線模式：後端圖譜不可用。</p>}
    {api&&<SimilarityRebuild api={api} adminWrites={adminWrites} onRebuilt={()=>read.clear()}/>}
    {trail.length>0&&<nav aria-label="走訪路徑" className="button-row">
      <button type="button" className="button small-button" disabled={trail.length<=1||read.state.phase==='loading'} onClick={back}>返回上一節點</button>
      {trail.map((c,i)=><button key={c.id} type="button" className={`button small-button${i===trail.length-1?' primary':''}`} disabled={read.state.phase==='loading'} onClick={()=>open(c.id,c.label,true)}>{c.label}</button>)}
    </nav>}
    <form onSubmit={e=>{e.preventDefault();open(id.trim());}}><label>中心節點 UUID <input value={id} maxLength={36} onChange={e=>{setId(e.target.value);read.clear();}}/></label><label>深度 <select value={hops} onChange={e=>{setHops(e.target.value==='2'?2:1);read.clear();}}><option value={1}>1 hop</option><option value={2}>2 hops</option></select></label><button className="button primary" disabled={!api||!validId(id.trim())||read.state.phase==='loading'}>讀取關聯</button></form>
    {read.state.phase==='loading'&&<p role="status">讀取中…</p>}{read.state.phase==='error'&&<p role="alert">{read.state.message}</p>}
    {data&&<><p>{data.nodes.length} 節點 · {visibleEdges.length}／{data.edges.length} 關聯{data.truncated?' · 結果已達上限':''}</p>
      {relations.length>1&&<label>篩選關係類型 <select value={relationFilter} onChange={e=>setRelationFilter(e.target.value)}><option value="">全部關係</option>{relations.map(r=><option key={r} value={r}>{r}</option>)}</select></label>}
      <h2>節點</h2><ul className="operations-list">{data.nodes.map(n=><li key={n.id}><button className="button small-button" onClick={()=>open(n.id,n.displayName||n.id.slice(0,8))} disabled={read.state.phase==='loading'}>{n.displayName||n.id}</button> <span>{n.kind} · {n.status}{n.anonymous?' · 匿名':''}</span>{n.assetId&&<Link href={'/asset/'+n.assetId}>圖片詳情</Link>}</li>)}</ul>
      <h2>關聯與證據</h2><ul className="operations-list">{visibleEdges.map(e=><li key={e.id}><strong>{e.relation}</strong><p>{data.nodes.find(n=>n.id===e.from)?.displayName||e.from} {e.directed?'→':'—'} {data.nodes.find(n=>n.id===e.to)?.displayName||e.to}</p><p>{e.origin} · {e.status}{e.rawScore!==null?' · '+(e.scoreKind||'raw')+' '+e.rawScore:''}</p>{e.evidence.length>0&&<details><summary>證據 {e.evidence.length}</summary><ul>{e.evidence.map((x,i)=><li key={i}>{x.relation} · {x.refKind} · {x.refId}</li>)}</ul></details>}</li>)}</ul></>}
  </section>;
}
