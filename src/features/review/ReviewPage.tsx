import { ThumbnailImage } from '../../shared/ui/ThumbnailImage.tsx';
import { EntityManagement } from './EntityManagement.tsx';
import type { GraphAPI } from '../graph/index.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReviewAPI, ReviewItem, ReviewState } from './contract.ts';
import { Link } from '../../shared/navigation.tsx';
import { useExplicitRead } from '../../shared/ui/useExplicitRead.ts';
import { safeError, AppError } from '../../core/errors.ts';
import { Badge, EmptyState, Loading, Notice, PageHeader } from '../../shared/ui/common.tsx';
import { CompactToolbar, CopyableValue, PropertyList, ResourceRow, SummaryStrip, TechnicalDetails, WrappingTabs } from '../../shared/ui/Information.tsx';
import { FloatingImageViewer, useImageViewer } from '../image-viewer/ui.ts';
import { viewerConcealed, type ReadAssetViewer, type ViewerCollection, type ViewerEntry, type ViewerImage, type ViewerRatingMode } from '../image-viewer/index.ts';
import { deletionVisibility, type DeletionController } from '../library/index.ts';
import { useDeletionRecords } from '../library/ui.ts';
import { readReviewEvidence, sameReviewItem, validReviewNote, type CandidateRead, type ReviewEvidence } from './review-evidence.ts';
import './review-workspace.css';

const tabs=[{id:'review',label:'候選審核'},{id:'entities',label:'實體管理'}] as const;
const states=[{id:'open',label:'待審核'},{id:'approved',label:'已接受'},{id:'rejected',label:'已拒絕'}] as const;
const stateLabel:Record<ReviewState,string>={open:'待審核',approved:'已接受',rejected:'已拒絕'};
const kindLabel:Record<ReviewItem['kind'],string>={entity_merge:'實體合併候選',entity_link:'實體關聯候選'};
const date=(s:string|null|undefined)=>s&&Number.isFinite(Date.parse(s))?new Date(s).toLocaleString('zh-TW'):'未提供';
type ReviewRead=Readonly<{state:ReviewState;items:readonly ReviewItem[];allowed:boolean}>;
function CandidatePanel({candidate,title}:{candidate:CandidateRead;title:string}){
  const graph=candidate.graph,node=graph?.nodes.find(n=>n.id===candidate.id);
  return <section className="review-candidate">
    <h3>{title}</h3>
    {!node?<p role="status">{candidate.error??'節點尚未確認'}</p>:<>
      <strong className="review-node-name">{node.displayName??(node.anonymous?'匿名實體':'未提供名稱')}</strong>
      <PropertyList items={[[ '類型',node.kind],['狀態',node.status],['身分',node.anonymous?'匿名':'後端已提供名稱']]}/>
      {node.assetId&&<Link className="text-link" href={'/asset/'+encodeURIComponent(node.assetId)}>查看 Asset（目前授權版本）</Link>}
      <p className="muted small">{graph!.nodes.length} 個節點 · {graph!.edges.length} 條關聯{graph!.truncated?' · 已截斷':''}</p>
      <TechnicalDetails title="關聯與證據" summary={graph!.edges.length+' 條'}>
        {graph!.edges.length===0?<p>此快照未回報關聯。</p>:graph!.edges.map(edge=><div className="review-edge" key={edge.id}>
          <strong>{edge.relation} · {edge.origin} · {edge.status}</strong>
          <PropertyList items={[[ '來源／目標',edge.from+' → '+edge.to],['方向',edge.directed?'有向':'無向'],['分數類型',edge.scoreKind??'未提供'],['原始分數',edge.rawScore??'未提供']]}/>
          {edge.evidence.length?<PropertyList label="證據引用" items={edge.evidence.map(e=>[e.relation,e.refKind+' · '+e.refId] as const)}/>:<p className="small muted">此關聯未回報證據引用。</p>}
        </div>)}
      </TechnicalDetails>
    </>}
    {candidate.id&&<><Link className="button small-button" href={'/graph?node='+encodeURIComponent(candidate.id)}>查看圖譜</Link><TechnicalDetails title="Node ID"><CopyableValue label="Node ID" value={candidate.id}/></TechnicalDetails></>}
  </section>;
}
function ReviewImage({image,ratingDisplay,blocked}:{image:ViewerImage;ratingDisplay:ViewerRatingMode;blocked:boolean}){
  const concealed=blocked||viewerConcealed(image,ratingDisplay);
  return <div className="review-image-preview thumbnail-frame">{concealed?<p role="status">圖片已依分級偏好或生命週期遮蔽。</p>: <ThumbnailImage sources={[image.preview,image.sample]} observation={image} scope={image.key} alt={image.title} loading="lazy" decoding="async" referrerPolicy="no-referrer" fallback={<p>目前沒有可讀取的授權縮圖。</p>}/>}</div>;
}
export function ReviewPage({api,adminWrites,graph,assetViewer=null,ratingDisplay='show',deletion=null}:{api:ReviewAPI|null;adminWrites:()=>Promise<boolean>;graph:GraphAPI|null;assetViewer?:ReadAssetViewer|null;ratingDisplay?:ViewerRatingMode;deletion?:DeletionController|null}) {
  const [tab,setTab]=useState<typeof tabs[number]['id']>('review');
  const [filter,setFilter]=useState<ReviewState>('open'),[note,setNote]=useState(''),[choice,setChoice]=useState<{item:ReviewItem;decision:'approve'|'reject'}|null>(null);
  const [selected,setSelected]=useState<string|null>(null);
  const [message,setMessage]=useState(''),[busy,setBusy]=useState(false),[unknown,setUnknown]=useState<string|null>(null);
  const lock=useRef<AbortController|null>(null),read=useExplicitRead<ReviewRead>(),evidence=useExplicitRead<ReviewEvidence>();
  const viewer=useImageViewer(),deleted=useDeletionRecords(deletion);
  const visibility=useCallback((entry:ViewerEntry)=>deletionVisibility(deleted,entry.post,entry.assetId),[deleted]);
  useEffect(()=>()=>{lock.current?.abort();lock.current=null;},[]);
  const data=read.state.phase==='ready'&&read.state.data.state===filter?read.state.data:null;
  const items=data?.items??[],allowed=data?.allowed===true;
  const current=items.find(it=>it.id===selected)??items[0]??null;
  const observed=evidence.state.phase==='ready'&&current&&sameReviewItem(evidence.state.data.item,current)?evidence.state.data:null;
  const image=observed?.image??null;
  const blockedImage=!!image&&deletionVisibility(deleted,image.post,image.asset?.assetId)!=='visible';
  const imageHref=image?.asset?'/asset/'+encodeURIComponent(image.asset.assetId)+'?revision='+encodeURIComponent(image.asset.contentRevision):null;
  const source:ViewerCollection|null=image&&imageHref&&current&&current.assetId&&current.revision&&assetViewer&&!blockedImage?{
    label:'Review evidence',previous:null,next:null,items:[{key:image.key,title:image.title,assetId:current.assetId,post:image.post,href:imageHref,read:async signal=>{const fresh=await assetViewer(current.assetId!,current.revision!,image.key,signal);if(fresh.key!==image.key||fresh.asset?.assetId!==current.assetId||fresh.asset?.contentRevision!==String(current.revision))throw new Error('圖片識別不符');return fresh;}}]
  }:null;
  async function reload(state:ReviewState){
    if(!api||lock.current)return;
    setChoice(null);evidence.clear();
    await read.load(async ctx=>{
      const items=await api.listItems({state,limit:50},ctx);
      let allowed=false;try{allowed=await adminWrites();}catch{/* read remains available */}
      if(!ctx.signal?.aborted&&state!=='open')setUnknown(previous=>previous&&items.some(i=>i.id===previous&&i.state===state)?null:previous);
      return {state,items,allowed};
    });
  }
  function chooseItem(id:string){
    if(busy)return;setSelected(id);setChoice(null);setNote('');evidence.clear();
  }
  function switchFilter(state:ReviewState){
    if(busy)return;setFilter(state);setSelected(null);setChoice(null);setNote('');read.clear();evidence.clear();
  }
  async function decide(){
    if(!api||!choice||!allowed||unknown||lock.current||!current||!sameReviewItem(current,choice.item)||current.state!=='open'||!validReviewNote(note))return;
    const ctrl=new AbortController();lock.current=ctrl;setBusy(true);const intent=choice;setChoice(null);setMessage('');
    const valid=()=>lock.current===ctrl&&!ctrl.signal.aborted;
    let sending=false;
    try{
      if(!await adminWrites()){if(valid())setMessage('管理寫入未開啟。');return;}
      if(!valid())return;
      const latest=await api.listItems({state:'open',limit:50},{signal:ctrl.signal});
      const before=latest.find(it=>it.id===intent.item.id);
      if(!before||!sameReviewItem(before,intent.item))throw new AppError('conflict','候選狀態或證據已變更；請重新讀取再決定。');
      if(!valid())return;
      sending=true;
      const result=await api.decide(intent.item.id,intent.decision,note.trim(),{signal:ctrl.signal});
      if(!valid())return;
      if(result.kind==='ambiguous'){setUnknown(intent.item.id);setMessage('結果未知；停止重送。請讀取已接受／拒絕清單查證。');}
      else {setMessage('後端已確認 '+stateLabel[result.value.state]);setNote('');}
    }catch(e){
      if(valid()){
        const error=safeError(e);
        if(sending&&['acceptance_unknown','unavailable','timeout','offline','canceled','unknown'].includes(error.code))setUnknown(intent.item.id);
        setMessage(error.message);
      }
    }finally{
      if(lock.current===ctrl){lock.current=null;setBusy(false);await reload(filter);}
    }
  }
  return <div className="operations-workspace review-workspace">
    <PageHeader eyebrow="PROCESSING / REVIEW" title="Review Center" description="比較候選實體、來源證據與狀態；只提交明確的人工決策。"/>
    <WrappingTabs label="審核工作區" items={tabs} selected={tab} onSelect={value=>{if(!busy){setTab(value);setChoice(null);evidence.clear();}}}/>
    <section className="panel panel-body">
      <CompactToolbar label="審核清單"><WrappingTabs label="審核狀態" items={states} selected={filter} onSelect={switchFilter}/>
        <button type="button" className="button primary" disabled={!api||busy||read.state.phase==='loading'} onClick={()=>void reload(filter)}>讀取審核</button>
      </CompactToolbar>
      <p className="small muted">管理讀取權限及本機管理寫入分開核對；本頁最多讀取 50 筆，不是全部審核紀錄。</p>
      {!api&&<Notice>離線模式：審核能力未開放，不送出任何管理請求。</Notice>}
      {read.state.phase==='loading'&&<Loading/>}{read.state.phase==='error'&&<p role="alert">{read.state.message}</p>}{message&&<p role="status">{message}</p>}
      {unknown&&<p role="alert">待查證項目：{unknown}。需從已接受或已拒絕清單讀回其終態，未確認前停止其他審核決策。</p>}
      <p>管理寫入：<Badge tone={allowed?'good':'disabled'}>{allowed?'本機允許嘗試（後端仍授權）':'尚未確認／未開放'}</Badge></p>
      {data&&<SummaryStrip label="本頁候選" compact items={[{id:'items',label:'本頁項目',value:items.length},{id:'merge',label:'合併',value:items.filter(i=>i.kind==='entity_merge').length},{id:'link',label:'關聯',value:items.filter(i=>i.kind==='entity_link').length}]}/>}
    </section>
    {tab==='entities'?<section className="panel panel-body"><h2>實體管理</h2>{api&&graph?<EntityManagement api={api} graph={graph} writable={allowed&&!busy&&!unknown&&!!data} onChanged={()=>{void reload(filter);}}/>:<Notice>需要已提供的 Review / Graph API。合併及拆分目前停用。</Notice>}</section>:<>
      {data&&items.length===0&&<EmptyState icon="jobs" title="本頁沒有候選" description="請選擇其他審核狀態或重新讀取。"/>}
      {current&&<div className="review-layout">
        <section className="panel panel-body review-list"><h2>候選清單</h2>{items.map(it=><ResourceRow key={it.id} primary={<button className="review-select" type="button" aria-pressed={current.id===it.id} disabled={busy} onClick={()=>chooseItem(it.id)}>{kindLabel[it.kind]}</button>} secondary={date(it.createdAt)+' · '+it.id.slice(0,8)} status={<Badge tone={it.state==='approved'?'good':it.state==='rejected'?'neutral':'warning'}>{stateLabel[it.state]}</Badge>}/>)}</section>
        <section className="panel panel-body review-detail">
          <h2>{kindLabel[current.kind]}</h2><p className="small muted">建立：{date(current.createdAt)}{current.decidedAt?' · 決策：'+date(current.decidedAt):''}</p>
          <CompactToolbar label="候選證據"><button type="button" className="button" disabled={!graph&&!assetViewer||busy||evidence.state.phase==='loading'} onClick={()=>{setChoice(null);void evidence.load(ctx=>readReviewEvidence(current,graph,assetViewer,ctx));}}>讀取比較證據</button><Badge tone={current.state==='open'?'warning':'neutral'}>{stateLabel[current.state]}</Badge></CompactToolbar>
          {evidence.state.phase==='loading'&&<Loading/>}{evidence.state.phase==='error'&&<p role="alert">{evidence.state.message}</p>}
          <div className="review-compare">{(observed?.candidates??[{id:current.nodeA,graph:null,error:'尚未讀取'},{id:current.nodeB,graph:null,error:'尚未讀取'}]).map((candidate,i)=><CandidatePanel key={i+':'+candidate.id} title={i===0?'候選 A':'候選 B'} candidate={candidate}/>)}</div>
          {image&&imageHref&&source?<section className="review-asset"><h3>已核對的來源圖片</h3><Link href={imageHref} data-viewer-key={image.key} onClick={e=>viewer.open(e,source,image.key)}><ReviewImage key={image.key} image={image} ratingDisplay={ratingDisplay} blocked={blockedImage}/></Link><Link className="button small-button" href={imageHref}>圖片詳細資料</Link></section>:<p className="muted small">來源圖片：{blockedImage?'目前不可顯示':observed?.imageError??'需先取得具明確 Revision 的授權證據。'}</p>}
          <TechnicalDetails title="後端候選資料與識別">
            <PropertyList items={[[ 'Review ID',<CopyableValue label="Review ID" value={current.id}/>],['Asset / Revision',current.assetId?current.assetId+' / '+(current.revision??'未提供'):'未提供']]}/>
            <pre className="review-payload">{JSON.stringify(current.payload,null,2).slice(0,16000)}</pre>
          </TechnicalDetails>
          <p className="muted small">關聯分數不是已校準機率；候選及 AI 證據不等於已確認身分。未回報或截斷的資料不補造。</p>
          <CompactToolbar label="審核決策">{(['approve','reject'] as const).map(decision=><button type="button" key={decision} className="button" disabled={!allowed||busy||!!unknown||current.state!=='open'} onClick={()=>{setNote('');setChoice({item:current,decision});}}>{decision==='approve'?'接受':'拒絕'}</button>)}</CompactToolbar>
          {choice&&sameReviewItem(choice.item,current)&&<section className="operations-confirm" aria-label="確認審核"><h3>確認{choice.decision==='approve'?'接受':'拒絕'}候選</h3><p>將影響上述實體關聯；提交前重新核對目前候選狀態與證據。</p><PropertyList items={[[ 'Review ID',current.id],['候選 A',current.nodeA||'未提供'],['候選 B',current.nodeB||'未提供']]}/><label>備註（最多 512 bytes）<input maxLength={512} value={note} disabled={busy} onChange={e=>setNote(e.target.value)}/></label>{!validReviewNote(note)&&<p role="alert">備註須為單行且不超過 512 bytes。</p>}<CompactToolbar label="確認決策"><button type="button" className="button primary" disabled={busy||!allowed||!!unknown||!validReviewNote(note)} onClick={()=>void decide()}>確認一次</button><button type="button" className="button" disabled={busy} onClick={()=>setChoice(null)}>返回</button></CompactToolbar></section>}
        </section>
      </div>}
    </>}
    {viewer.session&&<FloatingImageViewer session={viewer.session} ratingDisplay={ratingDisplay} onClose={viewer.close} onDetail={viewer.openDetail} visibility={visibility}/>}
  </div>;
}
