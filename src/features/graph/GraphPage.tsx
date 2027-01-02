import { SimilarityRebuild } from './SimilarityRebuild.tsx';
import { useState } from 'react';
import type { GraphAPI, Neighborhood } from './contract.ts';
import { Link } from '../../shared/navigation.tsx';
import { EmptyState, Notice, PageHeader } from '../../shared/ui/common.tsx';
import { useExplicitRead } from '../../shared/ui/useExplicitRead.ts';
const validId=(s:string)=>/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);
type Crumb = Readonly<{ id: string; label: string }>;
export function GraphPage({api, initialNode='', integratedMode=false, adminWrites}:{api:GraphAPI|null;initialNode?:string;integratedMode?:boolean;adminWrites:()=>Promise<boolean>}) {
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
  return <div className="operations-workspace">
    <PageHeader eyebrow="DISCOVER / GRAPH" title="知識圖譜" description="由審核中心候選項目或已知節點進入探索有限關聯；候選關聯不是已確認身分。"/>
    {integratedMode && <Notice>整合模式下，在可信角色證據尚未完成整合前，全域角色探索維持停用；未確認候選不會直接作為正式角色呈現。您仍可由「審核中心」檢視已授權候選節點。</Notice>}
    <section className="panel panel-body">
      {!api&&<p role="status">離線模式：後端圖譜不可用。</p>}
      {api&&<SimilarityRebuild api={api} adminWrites={adminWrites} onRebuilt={()=>read.clear()}/>}
      {trail.length>0&&<nav aria-label="走訪路徑" className="button-row" style={{marginTop:10}}>
        <button type="button" className="button small-button" disabled={trail.length<=1||read.state.phase==='loading'} onClick={back}>返回上一節點</button>
        {trail.map((c,i)=><button key={c.id} type="button" className={`button small-button${i===trail.length-1?' primary':''}`} disabled={read.state.phase==='loading'} onClick={()=>open(c.id,c.label,true)}>{c.label}</button>)}
      </nav>}
      {!data && read.state.phase !== 'loading' && (
        validId(initialNode.trim()) ? (
          <div className="panel panel-body" style={{ marginTop: 10 }}>
            <strong>已帶入來源節點</strong>
            <p className="small muted" style={{ marginTop: 4 }}>節點 UUID：<code>{initialNode.trim()}</code></p>
            <div className="button-row" style={{ marginTop: 8 }}>
              <button
                type="button"
                className="button primary"
                disabled={!api || !validId(id.trim())}
                onClick={() => open(id.trim())}
              >
                載入此節點
              </button>
              <Link className="button" href="/review">返回審核中心</Link>
            </div>
          </div>
        ) : (
          <EmptyState
            icon="graph"
            title="尚未載入圖譜節點"
            description="目前後端未提供全庫節點瀏覽清單，請先從「審核中心」點選候選實體的「查看圖譜」進入，或在下方進階查詢輸入節點 UUID。"
            action={
              <div className="button-row">
                <Link className="button primary" href="/review">前往審核中心</Link>
                <Link className="button" href="/posts">瀏覽圖庫</Link>
              </div>
            }
          />
        )
      )}
      <details open={Boolean(initialNode) || Boolean(id)} style={{marginTop:12}}>
        <summary className="small muted">進階：以節點 UUID 直接查詢關聯</summary>
        <form className="toolbar" style={{marginTop:8}} onSubmit={e=>{e.preventDefault();open(id.trim());}}>
          <label>中心節點 UUID <input value={id} maxLength={36} placeholder="例如 00000000-0000-4000-8000-..." onChange={e=>{setId(e.target.value);read.clear();}}/></label>
          <label>深度 <select value={hops} onChange={e=>{setHops(e.target.value==='2'?2:1);read.clear();}}><option value={1}>1 hop</option><option value={2}>2 hops</option></select></label>
          <button className="button primary" disabled={!api||!validId(id.trim())||read.state.phase==='loading'}>讀取關聯</button>
        </form>
      </details>
      {read.state.phase==='loading'&&<p role="status">讀取中…</p>}{read.state.phase==='error'&&<p role="alert">{read.state.message}</p>}
      {data&&<><p>{data.nodes.length} 節點 · {visibleEdges.length}／{data.edges.length} 關聯{data.truncated?' · 結果已達上限':''}</p>
        {relations.length>1&&<label>篩選關係類型 <select value={relationFilter} onChange={e=>setRelationFilter(e.target.value)}><option value="">全部關係</option>{relations.map(r=><option key={r} value={r}>{r}</option>)}</select></label>}
        <h2>節點</h2><ul className="operations-list">{data.nodes.map(n=><li key={n.id}><button className="button small-button" onClick={()=>open(n.id,n.displayName||n.id.slice(0,8))} disabled={read.state.phase==='loading'}>{n.displayName||n.id}</button> <span>{n.kind} · {n.status}{n.anonymous?' · 匿名':''}</span>{n.assetId&&<Link className="text-link" href={'/asset/'+n.assetId}>圖片詳情</Link>}</li>)}</ul>
        <h2>關聯與證據</h2><ul className="operations-list">{visibleEdges.map(e=><li key={e.id}><strong>{e.relation}</strong><p>{data.nodes.find(n=>n.id===e.from)?.displayName||e.from} {e.directed?'→':'—'} {data.nodes.find(n=>n.id===e.to)?.displayName||e.to}</p><p>{e.origin} · {e.status}{e.rawScore!==null?' · '+(e.scoreKind||'raw')+' '+e.rawScore:''}</p>{e.evidence.length>0&&<details><summary>證據 {e.evidence.length}</summary><ul>{e.evidence.map((x,i)=><li key={i}>{x.relation} · {x.refKind} · {x.refId}</li>)}</ul></details>}</li>)}</ul></>}
    </section>
  </div>;
}
