import { useCallback, useEffect, useRef, useState } from 'react';
import { safeError } from '../../core/errors.ts';
import { useRequest } from '../../shared/use-request.ts';
import { Badge, EmptyState, Notice, PageHeader } from '../../shared/ui/common.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import { Link } from '../../shared/navigation.tsx';
import { intents, strategies, roles, subjectKinds, relationKinds, parseFeatures } from './live.ts';
import type { Adaptive, LiveTextSearch, SearchRequest, SubjectPredicate, SubjectRequirement, Target, TextSpace, TextResultSet, TextResult } from './live.ts';
import { t } from '../../shared/text.ts';

const emptyTarget:Target={spaceId:'',profileId:'',scopes:[]};
const isUUID=(v:string)=>/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
function targetOf(spaces:readonly TextSpace[],draft:Target,multi=false):Target {
  const valid=spaces.filter(s=>s.profiles.length&&(!multi||s.documents.some(scope=>scope!=='region')));
  const space=valid.find(s=>s.id===draft.spaceId)??valid[0];
  if(!space)return emptyTarget;
  const documents=space.documents.filter(s=>!multi||s!=='region');
  const selected=draft.spaceId===space.id?draft.scopes.filter(s=>documents.includes(s)):[];
  return {spaceId:space.id,profileId:space.profiles.includes(draft.profileId)?draft.profileId:space.profiles[0]??'',scopes:selected.length?selected:documents.slice(0,1)};
}
function TargetPicker({spaces,value,onChange,multi=false}:{spaces:readonly TextSpace[];value:Target;onChange:(v:Target)=>void;multi?:boolean}) {
  const selected=targetOf(spaces,value,multi);
  const space=spaces.find(s=>s.id===selected.spaceId);
  return <div className="panel-body"><label>向量空間<select value={selected.spaceId} onChange={e=>onChange({spaceId:e.target.value,profileId:'',scopes:[]})}>{!space&&<option value="">無相容空間</option>}{spaces.filter(s=>s.profiles.length&&(!multi||s.documents.some(x=>x!=='region'))).map(s=><option key={s.id} value={s.id}>{s.id} · {s.metric} · {s.dimension}d</option>)}</select></label>
    <label>Query Profile<select value={selected.profileId} onChange={e=>onChange({...selected,profileId:e.target.value})}>{(space?.profiles??[]).map(p=><option key={p}>{p}</option>)}</select></label>
    <p className="small muted">{space?.description}</p>
    <div className="button-row">{(space?.documents??[]).filter(s=>!multi||s!=='region').map(s=><label className="checkbox-label" key={s}><input type="checkbox" checked={selected.scopes.includes(s)} onChange={e=>{const next=e.target.checked?[...selected.scopes,s]:selected.scopes.filter(x=>x!==s);if(next.length)onChange({...selected,scopes:next});}}/>{s}</label>)}</div>
  </div>;
}
function ResultPreview({item}:{item:TextResult}) {
  const [failed,setFailed]=useState(false);
  return <div className="post-placeholder">{failed?<Icon name="image"/>:<img className="live-thumbnail" loading="lazy" decoding="async" alt="目前授權的 Asset 縮圖" src={`/v1/assets/${item.assetId}/media/preview`} onError={()=>setFailed(true)}/>}</div>;
}
const numberLabel=(n:number|null)=>n===null?'未提供':n.toFixed(4);
function ResultEvidence({item}:{item:TextResult}){
  const a=item.assessment;
  return <details><summary>排序證據</summary>
    {item.fusionScore!==null&&<p>{item.fusionKind??'fusion'}: {numberLabel(item.fusionScore)}</p>}
    {a&&<><p>保守排序分數 {numberLabel(a.rankingScore)} · 樂觀上界 {numberLabel(a.upperBound)} · 已測證據覆蓋 {numberLabel(a.coverage)}</p><ul>{a.signals.map((s,i)=><li key={`${s.role}:${i}`}>{s.role}: {s.state==='missing'?'缺少證據':numberLabel(s.score)}{s.rank!==null?` · rank ${s.rank}`:''} {s.transform??''}</li>)}</ul>{a.constraints&&<><p>Tag: {a.constraints.tagState??'unknown'} ({a.constraints.tagMatches??'—'}/{a.constraints.tagTerms??'—'}) · Subject: {a.constraints.subjectState??'unknown'}</p>{a.constraints.subjectRefs.map(s=><p key={s}>Subject ref: {s}</p>)}{a.constraints.tagObservationIds.map(id=><p key={id}>Tag observation: {id}</p>)}{a.constraints.relations.map((r,i)=><p key={i}>{r.from} → {r.kind} → {r.to}</p>)}</>}</>}
    {item.components.map((c,i)=><p key={`${c.embeddingId??c.spaceId}:${i}`} className="small">{c.origin} · {c.spaceId} · {c.scope??'—'} · {c.metric??'distance'} {numberLabel(c.distance)} · rank {c.rank??'—'}{c.subjectRef?` · subject ${c.subjectRef}`:''}{c.snapshotId?` · snapshot ${c.snapshotId}`:''}</p>)}
  </details>;
}
export function LiveSearchPage({api,limit,location='/search'}:{api:LiveTextSearch;limit:number;location?:string}){
  const initial=new URL(location,'https://frontend.invalid').searchParams;
  const catalog=useRequest(useCallback((signal:AbortSignal)=>api.listCatalog({signal}),[api]));
  const [mode,setMode]=useState<SearchRequest['mode']>(initial.has('asset')?'image':'adaptive');
  const [text,setText]=useState(''),[targets,setTargets]=useState<readonly Target[]>([emptyTarget,emptyTarget]);
  const [asset,setAsset]=useState(initial.get('asset')??''),[revision,setRevision]=useState(initial.get('revision')??''),[imageSpace,setImageSpace]=useState(''),[origin,setOrigin]=useState<'full'|'enriched'>('full');
  const [intent,setIntent]=useState<Adaptive['intent']>('auto'),[strategy,setStrategy]=useState<Adaptive['strategy']>(undefined);
  const [selectedRoles,setRoles]=useState<readonly typeof roles[number][]>([]),[weightText,setWeightText]=useState('');
  const [required,setRequired]=useState(''),[hints,setHints]=useState('');
  const [kind,setKind]=useState(''),[features,setFeatures]=useState(''),[relation,setRelation]=useState(''),[toKind,setToKind]=useState(''),[toFeatures,setToFeatures]=useState('');
  const [approved,setApproved]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [result,setResult]=useState<TextResultSet|null>(null),[setId,setSetId]=useState(''),[rerankProfile,setRerankProfile]=useState(''),[rerankQuery,setRerankQuery]=useState(''),[rerankApproved,setRerankApproved]=useState(false);
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>{pending.current?.abort();pending.current=null;},[]);
  const spaces=catalog.data?.spaces??[];
  const imageSpaces=spaces.filter(s=>s.imageOrigins.length);
  const imageSelected=imageSpaces.find(s=>s.id===imageSpace)??imageSpaces[0];
  const originScope=imageSelected?.imageOrigins.includes(origin)?origin:imageSelected?.imageOrigins[0]??'full';
  const local=mode==='adaptive'&&(intent==='tags'||intent==='structured');
  const needsApproval=mode!=='image'&&!local;
  const imageNeeded=mode==='image'||mode==='hybrid';
  const image={assetId:asset.trim(),revision:Number(revision),spaceId:imageSelected?.id??'',originScope,scopes:[originScope]};
  const useTarget=(index:number,value:Target)=>setTargets(old=>old.map((v,i)=>i===index?value:v));
  const tags=(v:string)=>v.trim().split(/\s+/).filter(Boolean);
  function predicate(k:string,f:string):SubjectPredicate{const kind=subjectKinds.find(x=>x===k);const features=parseFeatures(f);return {...(kind?{kind}:{}),...(features.length?{features}:{})};}
  function build():SearchRequest {
    const top=Math.min(100,Math.max(1,limit)); const target=targetOf(spaces,targets[0]??emptyTarget);
    if(mode==='image')return {mode,image,limit:top};
    if(mode==='hybrid')return {mode,image,target,text,limit:top};
    if(mode==='single')return {mode,target,text,limit:top};
    if(mode==='multi')return {mode,targets:targets.map(t=>targetOf(spaces,t,true)),text,limit:top};
    const rel=relationKinds.find(k=>k===relation);
    const subject:SubjectRequirement|undefined=kind||features.trim()||rel?{...predicate(kind,features),...(rel?{relation:{kind:rel,to:predicate(toKind,toFeatures)}}:{})}:undefined;
    const weights:Record<string,number>=Object.create(null) as Record<string,number>;
    if(!local&&weightText.trim())for(const term of weightText.trim().split(/\s+/)){const [k,v,...rest]=term.split(':');if(!k||!v||rest.length)throw new Error('invalid weights');weights[k]=Number(v);}
    const adaptive:Adaptive={intent,...(!local&&strategy?{strategy}:{}),...(!local&&selectedRoles.length?{roles:selectedRoles}:{}),...(!local&&Object.keys(weights).length?{weights}:{}),...(required.trim()?{required_tags:tags(required)}:{}),...(hints.trim()?{tag_hints:tags(hints)}:{}),...(subject?{subject}:{})};
    return {mode:'adaptive',text,adaptive,limit:top};
  }
  async function execute(run:(signal:AbortSignal)=>Promise<TextResultSet>){
    if(pending.current)return;const ctrl=new AbortController();pending.current=ctrl;setBusy(true);setError('');setApproved(false);setRerankApproved(false);
    try{const next=await run(ctrl.signal);if(pending.current===ctrl){setResult(next);setSetId(next.id);}}
    catch(e){if(pending.current===ctrl)setError(safeError(e).message+'（未自動重送）');}
    finally{if(pending.current===ctrl){pending.current=null;setBusy(false);}}
  }
  function search(){if(needsApproval&&!approved)return;try{const request=build();setResult(null);void execute(signal=>api.run(request,approved,{signal}));}catch(e){setError(safeError(e).message);}}
  const reranker=(catalog.data?.rerankProfiles??[]).includes(rerankProfile)?rerankProfile:catalog.data?.rerankProfiles[0]??'';
  return <>
    <PageHeader eyebrow="EXPLORE / SEARCH" title={t.search} description="原生 Booru 標籤、單空間、多空間、自適應及既有圖片搜尋。" action={<Link className="button" href="/posts">原生標籤搜尋</Link>}/>
    <form className="panel search-workspace" onSubmit={e=>{e.preventDefault();search();}}>
      <fieldset disabled={busy} onChange={()=>setApproved(false)}>
        <legend>搜尋模式</legend><div className="tabs">{(['adaptive','single','multi','image','hybrid'] as const).map(m=><button type="button" key={m} aria-pressed={mode===m} onClick={()=>{setMode(m);setApproved(false);}}>{m}</button>)}</div>
        {catalog.phase!=='success'&&<p className="muted small">向量空間尚未取得{catalog.phase==='error'?`：${catalog.error.message}`:''}。本地條件仍可嘗試。 <button type="button" className="button" onClick={catalog.refresh}>重讀 Catalog</button></p>}
        {mode!=='image'&&!local&&<label>查詢文字<textarea rows={3} maxLength={2048} value={text} onChange={e=>setText(e.target.value)}/></label>}
        {(mode==='single'||mode==='hybrid')&&<TargetPicker spaces={spaces} value={targets[0]??emptyTarget} onChange={v=>useTarget(0,v)}/>}
        {mode==='multi'&&<>{targets.map((v,i)=><div key={i}><strong>Target {i+1}</strong><TargetPicker spaces={spaces} value={v} multi onChange={next=>useTarget(i,next)}/></div>)}<div className="button-row"><button type="button" className="button" disabled={targets.length>=4} onClick={()=>{setTargets(v=>[...v,emptyTarget]);setApproved(false);}}>新增空間</button><button type="button" className="button" disabled={targets.length<=2} onClick={()=>{setTargets(v=>v.slice(0,-1));setApproved(false);}}>移除最後空間</button></div></>}
        {imageNeeded&&<div className="panel-body"><label>已儲存 Asset UUID<input value={asset} onChange={e=>setAsset(e.target.value)} maxLength={36}/></label><label>Revision<input value={revision} inputMode="numeric" onChange={e=>setRevision(e.target.value)}/></label><label>影像向量空間<select value={imageSelected?.id??''} onChange={e=>setImageSpace(e.target.value)}>{!imageSelected&&<option value="">無可用空間</option>}{imageSpaces.map(s=><option key={s.id}>{s.id}</option>)}</select></label><label>Origin scope<select value={originScope} onChange={e=>setOrigin(e.target.value==='enriched'?'enriched':'full')}>{imageSelected?.imageOrigins.map(s=><option key={s}>{s}</option>)}</select></label><p className="muted small">只使用既有向量；不會上傳圖片。是否有有效向量由後端確認。</p></div>}
        {mode==='adaptive'&&<><label>搜尋意圖<select value={intent} onChange={e=>{const next=intents.find(x=>x===e.target.value);if(next)setIntent(next);}}>{intents.map(x=><option key={x}>{x}</option>)}</select></label>
          <label>必要標籤（空白分隔，最多 8 個）<input value={required} onChange={e=>setRequired(e.target.value)} maxLength={1024}/></label><label>提示標籤（最多 8 個）<input value={hints} onChange={e=>setHints(e.target.value)} maxLength={1024}/></label>
          <details open={intent==='structured'?true:undefined}><summary>同一主體與關係條件</summary><label>主體類型<select value={kind} onChange={e=>setKind(e.target.value)}><option value="">不限</option>{subjectKinds.map(v=><option key={v}>{v}</option>)}</select></label><label>每行 dimension:tag<textarea rows={3} value={features} onChange={e=>setFeatures(e.target.value)} placeholder={'appearance:white_hair\nappearance:red_eyes\nclothing:black_dress'} maxLength={1100}/></label><p className="small muted">維度：appearance, clothing, actions, expression, objects。缺少證據不算符合。</p>
          <label>關係<select value={relation} onChange={e=>setRelation(e.target.value)}><option value="">不限制</option>{relationKinds.map(v=><option key={v}>{v}</option>)}</select></label>{relation&&<><label>另一主體類型<select value={toKind} onChange={e=>setToKind(e.target.value)}><option value="">不限</option>{subjectKinds.map(v=><option key={v}>{v}</option>)}</select></label><label>另一主體特徵<textarea rows={2} value={toFeatures} onChange={e=>setToFeatures(e.target.value)} maxLength={1100}/></label></>}</details>
          {!local&&<details><summary>進階融合</summary><label>策略<select value={strategy??''} onChange={e=>setStrategy(strategies.find(v=>v===e.target.value))}><option value="">Backend 預設</option>{strategies.map(v=><option key={v}>{v}</option>)}</select></label><p className="small muted">空白代表由 Backend 選擇；目前 Catalog 不公開完整 Role 可用性。指定不存在的角色會被後端拒絕，不會靜默替換。</p><div className="button-row">{roles.map(v=><label key={v} className="checkbox-label"><input type="checkbox" checked={selectedRoles.includes(v)} onChange={e=>{const checked=e.target.checked;setRoles(old=>checked?[...old,v]:old.filter(x=>x!==v));}}/>{v}</label>)}</div><label>選用權重（role:weight）<input value={weightText} disabled={strategy==='rrf'} onChange={e=>setWeightText(e.target.value)} placeholder="visual:2 semantic:3" maxLength={200}/></label></details>}
          <p className="muted small">Adaptive 意圖由 Backend 分類；自然語言不代表硬性同一主體條件。Tags / Structured 為本地搜尋，不傳送查詢文字。</p></>}
      </fieldset>
      {needsApproval&&<label className="checkbox-label"><input type="checkbox" checked={approved} disabled={busy} onChange={e=>setApproved(e.target.checked)}/>我確認本次查詢與條件可送往已核准的 AI 上游。</label>}
      <div className="search-controls"><button className="button primary" disabled={busy||(needsApproval&&!approved)||(!local&&mode!=='image'&&!text.trim())||(imageNeeded&&(!isUUID(asset.trim())||!Number.isSafeInteger(Number(revision))||Number(revision)<1||!imageSelected))}>{busy?'搜尋中':'執行搜尋'}</button>{busy&&<button className="button" type="button" onClick={()=>{pending.current?.abort();pending.current=null;setBusy(false);setError('已停止等待；後端可能仍已執行，請勿自動重送。');}}>停止等待</button>}</div>
    </form>
    {error&&<p role="alert">{error}</p>}
    <section className="panel panel-body"><h2>Candidate Set</h2><label>Set UUID<input maxLength={36} value={setId} disabled={busy} onChange={e=>setSetId(e.target.value)}/></label><button className="button" disabled={busy||!isUUID(setId.trim())} onClick={()=>void execute(signal=>api.getSet(setId.trim(),{signal}))}>讀取既有結果（不呼叫模型）</button></section>
    {result&&<section className="panel gallery-panel"><div className="panel-body"><h2>搜尋結果</h2><p>{result.items.length} 筆 · {result.id} · {result.hidden} 筆不可見或失效</p><p>排序來源：{result.rankingSource??'未提供'} · {result.fusion??'單一空間'}</p>{result.adaptive&&<div><p>{result.adaptive.intent} / {result.adaptive.strategy} / {result.adaptive.version} · union {result.adaptive.unionCount??'—'} / eligible {result.adaptive.eligibleCount??'—'}</p>{result.adaptive.channels.map(c=><p className="small" key={c.role}>{c.role} · {c.spaceId??'local'} · weight {numberLabel(c.weight)}</p>)}<p>不可用角色：{result.adaptive.unavailable.join(', ')||'—'}</p></div>}</div>
    {result.items.length===0?<EmptyState/>:<div className="post-results grid">{result.items.map(item=><article className="post-card" key={item.candidateId}><Link href={`/asset/${item.assetId}?revision=${item.revision}`}><ResultPreview key={`${item.assetId}:${item.revision}`} item={item}/><strong>{item.assetId.slice(0,8)} · r{item.revision}</strong></Link>{item.distance!==null&&<Badge>{item.metric??'distance'}: {numberLabel(item.distance)}</Badge>}<ResultEvidence item={item}/></article>)}</div>}
    <div className="panel-body"><h3>重新排序（可選）</h3>{result.reranks.map(r=><div key={r.id}><p>{r.status} · {r.profile??'—'} · {r.error??''}</p><details><summary>Rerank scores</summary>{r.scores.map(s=><p key={s.candidateId}>{s.candidateId} · rank {s.rank} · {numberLabel(s.score)}</p>)}</details></div>)}<fieldset disabled={busy||!reranker} onChange={()=>setRerankApproved(false)}><label>Rerank Profile<select value={reranker} onChange={e=>setRerankProfile(e.target.value)}>{(catalog.data?.rerankProfiles??[]).map(p=><option key={p}>{p}</option>)}</select></label><label>再次提供查詢文字<input maxLength={2048} value={rerankQuery} onChange={e=>setRerankQuery(e.target.value)}/></label></fieldset><label className="checkbox-label"><input type="checkbox" checked={rerankApproved} disabled={busy||!reranker} onChange={e=>setRerankApproved(e.target.checked)}/>我另外核准查詢與候選文字證據外傳（不送圖片 bytes）。</label><button className="button" disabled={busy||!reranker||!rerankQuery.trim()||!rerankApproved} onClick={()=>void execute(signal=>api.rerank(result.id,reranker,rerankQuery,rerankApproved,{signal}))}>Rerank</button></div></section>}
    <Notice>距離、融合分數、覆蓋率及 Rerank 分數不是機率。圖片預覽是後端目前授權的媒體，不是歷史 Revision 的封存檔。</Notice>
  </>;
}
