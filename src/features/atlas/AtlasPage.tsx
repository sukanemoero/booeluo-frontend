import { AtlasCreate } from './AtlasCreate.tsx';
import { useState } from 'react';
import type { AtlasAPI, AtlasProjection } from './contract.ts';
import { Link } from '../../shared/navigation.tsx';
import { EmptyState, PageHeader } from '../../shared/ui/common.tsx';
import { useExplicitRead } from '../../shared/ui/useExplicitRead.ts';
const validId=(s:string)=>/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);
type RecentProjection = Readonly<{ id: string; spaceId: string; status: string }>;
export function AtlasPage({api,adminWrites}:{api:AtlasAPI|null;adminWrites:()=>Promise<boolean>}) {
  const [id,setId]=useState(''),[selected,setSelected]=useState('');
  const [recent,setRecent]=useState<readonly RecentProjection[]>([]);
  const read=useExplicitRead<AtlasProjection>();
  const p=read.state.phase==='ready'?read.state.data:null;
  const points=p?.points??[];
  // Fixed display window, not a similarity metric. Never fabricate a projection.
  const shown=points.slice(0,2000);
  let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
  for(const pt of shown){minX=Math.min(minX,pt.x);maxX=Math.max(maxX,pt.x);minY=Math.min(minY,pt.y);maxY=Math.max(maxY,pt.y);}
  const scale=(v:number,min:number,max:number)=>max===min?200:20+360*((v/2-min/2)/(max/2-min/2));
  const current=shown.find(x=>x.embeddingId===selected);
  const remember = (proj: AtlasProjection) => {
    setRecent(old => [{ id: proj.id, spaceId: proj.spaceId, status: proj.status }, ...old.filter(x => x.id !== proj.id)].slice(0, 10));
  };
  const loadProjection = (projId: string) => {
    if (!api || !validId(projId)) return;
    setId(projId);
    setSelected('');
    void read.load(async (ctx) => {
      const loaded = await api.getProjection(projId, ctx);
      if (!ctx.signal?.aborted) remember(loaded);
      return loaded;
    });
  };
  return <div className="operations-workspace">
    <PageHeader eyebrow="DISCOVER / ATLAS" title="向量地圖" description="探索後端已計算的二維向量投影。2D 距離僅供視覺瀏覽，不代表角色身分或相似度真值。"/>
    <section className="panel panel-body">
      {!api&&<p role="status">離線模式：投影不可用。</p>}
      {api&&<AtlasCreate api={api} adminWrites={adminWrites} onCreated={proj=>{remember(proj);loadProjection(proj.id);}}/>}
      {recent.length > 0 && (
        <nav aria-label="本次工作階段已開啟的投影" className="button-row" style={{marginTop:10}}>
          <span className="small muted">本次投影：</span>
          {recent.map(item => (
            <button
              key={item.id}
              type="button"
              className={`button small-button${p?.id === item.id ? ' primary' : ''}`}
              disabled={read.state.phase === 'loading'}
              onClick={() => loadProjection(item.id)}
            >
              {item.spaceId} · {item.id.slice(0, 8)}
            </button>
          ))}
        </nav>
      )}
      {!p && read.state.phase !== 'loading' && (
        <EmptyState
          icon="grid"
          title="尚未載入向量投影"
          description="目前後端未提供全庫投影清單 API。管理員可展開上方「建立 / 重用 Atlas 投影」建立新投影，或在下方進階查詢輸入既有 Projection UUID。"
          action={
            <div className="button-row">
              <Link className="button" href="/search">前往語意搜尋</Link>
              <Link className="button" href="/posts">瀏覽圖庫</Link>
            </div>
          }
        />
      )}
      <details open={Boolean(id)} style={{marginTop:12}}>
        <summary className="small muted">進階：以 Projection UUID 直接載入投影</summary>
        <form className="toolbar" style={{marginTop:8}} onSubmit={e=>{e.preventDefault();loadProjection(id.trim());}}>
          <label>Projection UUID <input value={id} maxLength={36} placeholder="輸入既有投影 UUID" onChange={e=>{setId(e.target.value);read.clear();setSelected('');}}/></label>
          <button className="button primary" disabled={!api||!validId(id.trim())||read.state.phase==='loading'}>讀取投影</button>
        </form>
      </details>
      {read.state.phase==='loading'&&<p role="status">讀取中…</p>}{read.state.phase==='error'&&<p role="alert">{read.state.message}</p>}
      {p&&<><p>{p.algorithm} · {p.spaceId} · 已顯示 {shown.length}／可見 {points.length} 點{p.hiddenPoints>0?' · 部分點不可見':''}</p>{p.status==='insufficient_data'?<p>向量不足，至少需要 {p.minPoints} 筆。</p>:<><p>{points.length>shown.length?'僅顯示前 2000 點；其餘可使用其他查詢。':''}</p><svg viewBox="0 0 400 400" style={{width:'100%',maxHeight:480}} role="group" aria-label="後端 PCA 二維投影（可用方向鍵或點擊選取點位）">{shown.map((pt,idx)=><circle key={pt.embeddingId} cx={scale(pt.x,minX,maxX)} cy={400-scale(pt.y,minY,maxY)} r={selected===pt.embeddingId?6:3} fill="currentColor" opacity={selected===pt.embeddingId?1:0.55} tabIndex={0} role="button" aria-label={`向量點 ${idx+1}：${pt.asset.assetId} rev ${pt.asset.contentRevision}`} aria-pressed={selected===pt.embeddingId} onClick={()=>setSelected(pt.embeddingId)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setSelected(pt.embeddingId);}else if(e.key==='ArrowRight'&&idx+1<shown.length){e.preventDefault();setSelected(shown[idx+1]!.embeddingId);}else if(e.key==='ArrowLeft'&&idx>0){e.preventDefault();setSelected(shown[idx-1]!.embeddingId);}}}/>)}</svg><label>選取向量 <select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">選擇圖片</option>{shown.map(pt=><option key={pt.embeddingId} value={pt.embeddingId}>{pt.asset.assetId} · rev {pt.asset.contentRevision}</option>)}</select></label>{current&&<p><Link className="text-link" href={'/asset/'+current.asset.assetId+'?revision='+current.asset.contentRevision}>開啟圖片詳情</Link></p>}</>}</>}
    </section>
  </div>;
}
