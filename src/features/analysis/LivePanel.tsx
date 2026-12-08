import { useCallback, useEffect, useRef, useState } from 'react';
import type { PostRef } from '../../core/contracts.ts';
import { safeError } from '../../core/errors.ts';
import { useRequest } from '../../shared/use-request.ts';
import { Badge, EmptyState, Loading, OfflineState, PageHeader } from '../../shared/ui/common.tsx';
import { Link } from '../../shared/navigation.tsx';
import { TransferApprovalControl } from './TransferApprovalControl.tsx';
import { refreshPlans } from './live.ts';
import type { Evidence, LiveAnalysisRead, LiveEvidence, RefreshPlan } from './live.ts';
import type { Facet, RegionSet } from './evidence-model.ts';

const states:Readonly<Record<Facet['state'],string>>={present:'可見',absent:'未見',unknown:'不確定',not_applicable:'不適用'};
function Facets({items}:{items:readonly Facet[]}){
  return items.length?<dl>{items.map((f,i)=><div key={`${f.dimension}:${i}`}><dt>{f.dimension}</dt><dd><Badge>{states[f.state]}</Badge> {f.tags.join(' · ')||'—'}</dd></div>)}</dl>:<p className="muted small">未提供特徵</p>;
}
function EvidenceCard({item,adopted}:{item:Evidence;adopted:boolean|null}){
  const u=item.understanding;
  return <article className="panel panel-body"><h3>{item.text}</h3><p className="muted small">{item.kind} · {item.source} · {item.sourceRef} · {item.lifecycle} · {item.id}</p><p>{adopted===null?'Snapshot 狀態未知':adopted?'目前 Snapshot 引用此證據（不代表人工確認）':'未列於此 Snapshot 採用來源'}{item.score!==null?` · ${item.scoreKind||'raw_score'} ${item.score}`:''}</p>
  {item.classification&&<p>{[item.classification.domain,item.classification.medium,...item.classification.subjects,item.classification.composition].filter(Boolean).join(' · ')}</p>}
  {u&&<><h4>多維度理解</h4><p>{u.taxonomy??'—'} · {u.contentKind??'—'} · 攝影人物數量估計 {u.realPersonCount??'unknown'} · 虛構／風格化主體數量估計 {u.fictionalCharacterCount??'unknown'}</p><Facets items={u.facets}/>
    <h4>主觀印象 / Affective</h4>{u.impressions.length?u.impressions.map((i,n)=><div key={n}><strong>{i.kind}: {i.tags.join(' · ')}</strong><p>{i.description}</p><small>支持線索：{i.evidenceTags.join(' · ')||'未提供'}</small></div>):<p>未提供主觀印象</p>}<p className="muted small">情緒及氛圍是模型解讀，不是人物的真實心理狀態或機率。</p>
    <h4>Subject Analysis</h4><p>{u.subjectTaxonomy??'未提供'} · Coverage: {u.coverage??'unknown'}</p>{u.subjects.length>0&&<svg role="img" aria-label="主體位置提議（正規化座標）" viewBox="0 0 1000 1000" width="100%" height="220"><rect x="0" y="0" width="1000" height="1000" stroke="currentColor" fill="none" strokeWidth="4"/>{u.subjects.map(s=>s.box?<g key={s.id}><rect x={s.box[0]} y={s.box[1]} width={s.box[2]!-s.box[0]!} height={s.box[3]!-s.box[1]!} stroke="currentColor" fill="none" strokeWidth="8"/><text x={s.box[0]} y={Math.min(995,s.box[1]!+40)} fill="currentColor" fontSize="32">{s.id}</text></g>:null)}</svg>}
    {u.subjects.map(s=><details key={s.id}><summary>{s.id} · {s.kind} · {s.box?.join(', ')??'未定位'}</summary><Facets items={s.facets}/></details>)}{u.relations.map((r,i)=><p key={i}>{r.from} → {r.kind} → {r.to}</p>)}<p className="muted small">Subject ID 僅在該 Observation 內有效；框為模型提議，不是已確認身分或 detector 結果。</p></>}
  </article>;
}
function Regions({sets}:{sets:readonly RegionSet[]}){
  return <section><h3>Regions</h3>{!sets.length&&<p>此 Revision 尚無區域紀錄。</p>}{sets.map(s=><details key={s.id}><summary>{s.detector??'Detector'} · {s.outcome} · {s.synthetic?'合成測試框':s.detected?'偵測提議':'未偵測'} · {s.regions.length} regions</summary><p>{s.reason??''} · oriented source {s.width??'—'} × {s.height??'—'} · {s.inputArtifactId??'—'}</p>
    {s.width&&s.height&&s.width>0&&s.height>0&&<svg viewBox={`0 0 ${s.width} ${s.height}`} width="100%" height="230" role="img" aria-label="區域座標示意；非原圖疊合"><rect x="0" y="0" width={s.width} height={s.height} fill="none" stroke="currentColor" vectorEffect="non-scaling-stroke"/>{s.regions.filter(r=>r.box.x+r.box.w<=s.width!&&r.box.y+r.box.h<=s.height!).map(r=><g key={r.id}><rect x={r.box.x} y={r.box.y} width={r.box.w} height={r.box.h} fill="none" stroke="currentColor" vectorEffect="non-scaling-stroke" strokeWidth="2"/><title>{r.label}</title></g>)}</svg>}
    <p className="muted small">此圖僅顯示 oriented source pixel 座標，未將不同 derivative 或 EXIF 座標硬疊到原圖。</p><div className="post-results grid">{s.regions.map(r=><article className="post-card" key={r.id}>{r.crop&&<div className="post-placeholder"><img className="live-thumbnail" src={r.crop} alt={`授權 crop ${r.label}`} loading="lazy"/></div>}<strong>{r.label}{r.synthetic?' · synthetic':''}</strong><small>{r.box.x}, {r.box.y}, {r.box.w} × {r.box.h}</small><small>{r.scoreKind}: {r.score??'—'} · crop output embedding: {r.embeddingStatus??'尚未提交'}</small></article>)}</div>
    {s.bindings.map((b,i)=><p key={i}>{b.subjectRef} → {b.regionId} · IoU {b.iou??'—'} · snapshot {b.snapshotId} ({b.method})</p>)}<p className="muted small">Subject Binding 為幾何關聯，不是角色辨識；crop embedding 狀態不代表獨立 Region Representation 已建立。</p>
  </details>)}</section>;
}
function RefreshControl({api,data,reload}:{api:LiveAnalysisRead;data:LiveEvidence;reload:()=>void}){
  const [plan,setPlan]=useState<RefreshPlan>('p2-semantic-v5-refresh'),[approved,setApproved]=useState(false),[busy,setBusy]=useState(false),[locked,setLocked]=useState(false),[message,setMessage]=useState(''),[jobId,setJobId]=useState<string|null>(null);
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>{pending.current?.abort();pending.current=null;},[]);
  const enabled=!!data.assetId&&data.revision===data.asset?.currentRevision&&data.asset?.revisions.some(r=>r.revision===data.revision&&r.storageState==='stored')&&data.approval.value===true;
  async function submit(){
    if(!data.assetId||data.revision===null||!enabled||!approved||locked||pending.current)return;
    const ctrl=new AbortController();pending.current=ctrl;setBusy(true);setApproved(false);setMessage('');const key=crypto.randomUUID();
    try{const result=await api.refresh(data.assetId,data.revision,plan,key,true,{signal:ctrl.signal});if(pending.current!==ctrl)return;setJobId(result.jobId);setMessage('後端已受理；請從任務頁查看。');setLocked(true);}
    catch(e){if(pending.current===ctrl){const error=safeError(e);setMessage(error.message);if(['acceptance_unknown','unavailable','conflict'].includes(error.code))setLocked(true);}}
    finally{if(pending.current===ctrl){pending.current=null;setBusy(false);}}
  }
  return <section className="panel panel-body"><h3>Analysis Refresh</h3><p>外傳核准：{data.approval.value===true?'有效':data.approval.value===false?'未取得有效核准':'未確認'}</p>{data.approval.error&&<p className="small muted">{data.approval.error}</p>}
    <label>Refresh Plan<select value={plan} disabled={!enabled||busy||locked} onChange={e=>{const v=refreshPlans.find(p=>p===e.target.value);if(v)setPlan(v);setApproved(false);}}>{refreshPlans.map(p=><option key={p}>{p}</option>)}</select></label>
    <p className="muted small">v3：區域與比較；v4：語意及氛圍；v5：使用既有 Snapshot、Subject 與 Derivative，包含區域及融合表示。均不重跑 Vision。Backend 決定當前可用性及前置條件。</p>
    <label className="checkbox-label"><input type="checkbox" disabled={!enabled||busy||locked} checked={approved} onChange={e=>setApproved(e.target.checked)}/>確認此 Asset 衍生資料可依現有授權送往 AI 上游。</label>
    <div className="button-row"><button className="button primary" disabled={!enabled||!approved||busy||locked} onClick={()=>void submit()}>提交 Refresh</button><button className="button" disabled={busy} onClick={reload}>重新讀取 Asset / Jobs</button></div>{message&&<p role="status">{message}</p>}{jobId&&<Link href={`/jobs/${jobId}`}>查看任務</Link>}{locked&&<p className="muted small">不會自動重送；若結果不確定，先核對此 Asset 的工作紀錄。</p>}
  </section>;
}
function AnalysisContent({api,data,reload,full=false}:{api:LiveAnalysisRead;data:LiveEvidence;reload:()=>void;full?:boolean}){
  if(!data.assetId||!data.asset)return <EmptyState title="尚無 Processing 資產" description="此圖片仍可瀏覽，尚未建立可讀取的分析連結。"/>;
  const a=data.asset,rev=data.revision;const current=rev===a.currentRevision;
  const adopted=new Set(data.snapshot?.observationIds??[]);
  return <div className="panel-body"><p>Asset {a.id} · Revision {rev} / current {a.currentRevision} · generation {a.generation} · {a.lifecycle}</p>
    {!current&&<p className="muted">歷史 Revision：目前媒體不視為此歷史版本的圖片，Refresh 已停用。</p>}
    {a.post&&<Link href={`/posts/${encodeURIComponent(a.post.instanceId)}/${a.post.postId}`}>已授權 Booru Post #{a.post.postId}</Link>}
    {full&&current&&(a.media.sample||a.media.preview)&&<div className="panel media-placeholder"><img className="live-original" src={a.media.sample??a.media.preview??undefined} alt="目前授權資產"/></div>}
    {full&&<><h3>Asset / Storage</h3><p>Integrity: {a.integrity??'尚未取得'}</p>{a.revisions.map(r=><p key={r.revision}><Link href={`/asset/${a.id}?revision=${r.revision}`}>Revision {r.revision}</Link> · {r.lifecycle} · {r.storageState??'—'} · {r.sizeBytes??'—'} bytes</p>)}{a.measurements.filter(m=>m.revision===rev).map((m,i)=><p key={i}>{m.algorithm??'—'} · {m.width??'—'} × {m.height??'—'} · {m.aspect??'—'} · {m.orientation??'—'} · {m.technicalTags.join(' ')}</p>)}<h3>標籤來源</h3><p>Booru last read: {a.booruTags?.join(' ')??'未取得／未授權'}</p><p>Technical proposals: {a.technicalTags.map(t=>`${t.tag} (${t.policy??'—'}, adopted=${t.adopted??'unknown'})`).join(' · ')||'—'}</p><p>Writeback ledger: {a.writebackTags.map(t=>`${t.tag} (${t.domain??'—'} / ${t.state??'—'})`).join(' · ')||'—'}</p></>}
    <h3>Snapshot / Observations</h3><p>{data.snapshot?`Snapshot ${data.snapshot.id} · v${data.snapshot.version} · ${data.snapshot.policy}`:'尚未取得 Snapshot'} · 最多 200 筆最新 Observation</p>{data.errors.map((e,i)=><p role="status" key={i}>{e}</p>)}
    {data.snapshot&&<p className="small muted">Snapshot 引用 {data.snapshot.observationIds.length} 筆；本次列表中可見 {data.observations.filter(o=>adopted.has(o.id)).length} 筆。</p>}
    {!data.observations.length?<p>沒有已取得的證據，不代表特徵不存在或分析已完成。</p>:data.observations.map(o=><EvidenceCard item={o} adopted={data.snapshot?adopted.has(o.id):null} key={o.id}/>)}
    {data.regions.value?<Regions sets={data.regions.value}/>:<p>Regions 未取得：{data.regions.error}</p>}
    <h3>Comparisons</h3>{data.comparisons.value?<><p>未顯示的 pair：{data.comparisons.value.hidden}</p>{data.comparisons.value.items.map(c=><details key={c.id}><summary>{c.state} · {c.other.assetId.slice(0,8)} · r{c.other.revision}</summary><Link href={`/asset/${c.other.assetId}?revision=${c.other.revision}`}>查看另一個 Asset</Link><p>{c.reason??''}</p>{c.realPersonExcluded?<p>真人比較排除，沒有身分判定。</p>:<>{c.judgments.map((j,i)=><p key={i}>{j.dimension}: {j.verdict} · {j.modelVerdict??'—'} · {j.adjustment??'—'} · {j.scoreKind??'—'} {j.confidence??'—'}</p>)}{c.evidence.map((e,i)=><p key={i}>{e.dimension} · {e.image} · {e.relation} · {e.cue}: {e.note}</p>)}</>}</details>)}<p className="muted small">比較為模型證據及政策裁決，不代表已確認身分或作品合併。</p></>:<p>Comparisons 未取得：{data.comparisons.error}</p>}
    <h3>Representation</h3><p>Backend 尚未提供完整的每 Asset、每 Space 的有效向量狀態。不能從成功的 Job 推定目前所有向量仍然有效。</p><Link href={`/search?asset=${a.id}&revision=${rev}`}>使用此 Revision 搜尋相似圖片</Link>
    <h3>Processing History</h3>{a.jobs.filter(j=>j.revision===rev).map(j=><p key={j.id}><Link href={`/jobs/${j.id}`}>{j.plan}</Link> · {j.state} · {j.createdAt??'—'}</p>)}
    <TransferApprovalControl key={`approval:${a.id}:${rev}`} api={api} data={data} reload={reload}/>
    <RefreshControl key={`${a.id}:${rev}`} api={api} data={data} reload={reload}/>
    <p className="muted small">瀏覽只讀取已保存資料，不觸發模型請求；模型輸出以文字安全呈現。</p>
  </div>;
}
export function LiveAnalysisPanel({api,post}:{api:LiveAnalysisRead;post:PostRef}){
  const {instanceId,postId}=post;
  const result=useRequest(useCallback((signal:AbortSignal)=>api.read({instanceId,postId},{signal}),[api,instanceId,postId]));
  return <section className="panel">{result.phase==='loading'?<Loading/>:result.phase==='error'?<OfflineState error={result.error} retry={result.refresh}/>:<AnalysisContent api={api} data={result.data} reload={result.refresh}/>}</section>;
}
export function AssetDetailPage({api,id,revision}:{api:LiveAnalysisRead;id:string;revision:number|null}){
  const result=useRequest(useCallback((signal:AbortSignal)=>api.readAsset(id,revision,{signal}),[api,id,revision]));
  return <><Link href="/posts">返回圖庫</Link><PageHeader eyebrow="LIBRARY / ASSET" title={id} description="資產版本、技術屬性與 AI 證據。" action={<button className="button" onClick={result.refresh}>重新讀取</button>}/><section className="panel">{result.phase==='loading'?<Loading/>:result.phase==='error'?<OfflineState error={result.error} retry={result.refresh}/>:<AnalysisContent api={api} data={result.data} reload={result.refresh} full/>}</section></>;
}
