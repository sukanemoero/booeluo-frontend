import { ThumbnailImage } from '../../shared/ui/ThumbnailImage.tsx';
import { EntityManagement } from './EntityManagement.tsx';
import type { GraphAPI } from '../graph/index.ts';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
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
const date=(s:string|null|undefined)=>s&&Number.isFinite(Date.parse(s))?new Date(s).toLocaleString('zh-TW',{hour12:false}):'未提供';
type ReviewRead=Readonly<{state:ReviewState;items:readonly ReviewItem[];allowed:boolean;next:string|null;cursor:string|null}>;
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
export function ReviewPage({extended=false,api,adminWrites,graph,assetViewer=null,ratingDisplay='show',deletion=null,duplicates=null}:{extended?:boolean;api:ReviewAPI|null;adminWrites:()=>Promise<boolean>;graph:GraphAPI|null;assetViewer?:ReadAssetViewer|null;ratingDisplay?:ViewerRatingMode;deletion?:DeletionController|null;duplicates?:ReactNode}) {
  const [tab,setTab]=useState<typeof tabs[number]['id']>('review');
  const [filter,setFilter]=useState<ReviewState>('open');
  const [kindFilter,setKindFilter]=useState<''|ReviewItem['kind']>('');
  const [unreadOnly,showUnread]=useState(false);
  const [order,setOrder]=useState<'oldest'|'newest'>('oldest');
  const [drafts,setDrafts]=useState<Record<string,string>>({});
  const [choice,setChoice]=useState<{item:ReviewItem;decision:'approve'|'reject'}|null>(null);
  const [selected,setSelected]=useState<string|null>(null);
  const [message,setMessage]=useState(''),[busy,setBusy]=useState(false),[unknown,setUnknown]=useState<string|null>(null);
  const [verifying,setVerifying]=useState(false);
  const lock=useRef<AbortController|null>(null),read=useExplicitRead<ReviewRead>(),evidence=useExplicitRead<ReviewEvidence>();
  const viewer=useImageViewer(),deleted=useDeletionRecords(deletion);
  const visibility=useCallback((entry:ViewerEntry)=>deletionVisibility(deleted,entry.post,entry.assetId),[deleted]);
  useEffect(()=>()=>{lock.current?.abort();lock.current=null;},[]);
  const data=read.state.phase==='ready'&&read.state.data.state===filter?read.state.data:null;
  const items=data?.items??[],allowed=data?.allowed===true;
  const current=selected ? (items.find(it=>it.id===selected)??null) : (items[0]??null);
  const draftKey = current ? JSON.stringify([current.id, current.evidenceVersion ?? '']) : '';
  const note = draftKey ? (drafts[draftKey] ?? '') : '';
  const setNote = (value: string) => {
    if (!draftKey) return;
    setDrafts(old => ({ ...old, [draftKey]: value }));
  };
  const observed=evidence.state.phase==='ready'&&current&&sameReviewItem(evidence.state.data.item,current)?evidence.state.data:null;
  const image=observed?.image??null;
  const blockedImage=!!image&&deletionVisibility(deleted,image.post,image.asset?.assetId)!=='visible';
  const imageHref=image?.asset?'/asset/'+encodeURIComponent(image.asset.assetId)+'?revision='+encodeURIComponent(image.asset.contentRevision):null;
  const source:ViewerCollection|null=image&&imageHref&&current&&current.assetId&&current.revision&&assetViewer&&!blockedImage?{
    label:'Review evidence',previous:null,next:null,items:[{key:image.key,title:image.title,assetId:current.assetId,post:image.post,href:imageHref,read:async signal=>{const fresh=await assetViewer(current.assetId!,current.revision!,image.key,signal);if(fresh.key!==image.key||fresh.asset?.assetId!==current.assetId||fresh.asset?.contentRevision!==String(current.revision))throw new Error('圖片識別不符');return fresh;}}]
  }:null;
  async function reload(state:ReviewState,cursor:string|null=null){
    if(!api||lock.current)return;
    setChoice(null);evidence.clear();
    const prevSelected = selected;
    await read.load(async ctx=>{
      const query = {
        state,
        limit: 50,
        ...(kindFilter ? { kind: kindFilter } : {}),
        ...(extended ? {order,cursor,...(unreadOnly?{unread:true}:{})} : {}),
      };
      const {items,next}=extended&&api.listItemsPage ? await api.listItemsPage(query,ctx) : {items:await api.listItems(query,ctx),next:null};
      let allowed=false;try{allowed=await adminWrites();}catch{/* read remains available */}
      if(!ctx.signal?.aborted){
        if(state!=='open')setUnknown(previous=>previous&&items.some(i=>i.id===previous&&i.state===state)?null:previous);
        if(prevSelected && !items.some(i=>i.id===prevSelected)){
          setSelected(null);
          setMessage('先前選取的項目已不在目前清單（可能已由其他人處理）。');
        }
      }
      return {state,items,allowed,next,cursor};
    });
  }
  async function verifyUnknown(){
    if(!api||!unknown||!api.getItem||verifying)return;
    setVerifying(true);
    try{
      const item=await api.getItem(unknown);
      if(item.state==='approved'||item.state==='rejected'){
        setUnknown(null);
        setMessage(`已查證項目 ${unknown.slice(0,8)} 最終狀態：${stateLabel[item.state]}。`);
      }else{
        setMessage(`已查證項目 ${unknown.slice(0,8)} 目前仍為「待審核」。未重新送出任何決策。`);
      }
    }catch(e){
      setMessage(`查證失敗：${safeError(e).message}`);
    }finally{
      setVerifying(false);
    }
  }
  function chooseItem(id:string){
    if(busy)return;setSelected(id);setChoice(null);evidence.clear();
  }
  function switchFilter(state:ReviewState){
    if(busy)return;setFilter(state);setSelected(null);setChoice(null);read.clear();evidence.clear();
  }
  async function decide(){
    if(!api||!choice||!allowed||unknown||lock.current||!current||!sameReviewItem(current,choice.item)||current.state!=='open'||!validReviewNote(note))return;
    const ctrl=new AbortController();lock.current=ctrl;setBusy(true);const intent=choice;setChoice(null);setMessage('');
    const valid=()=>lock.current===ctrl&&!ctrl.signal.aborted;
    let sending=false;
    try{
      if(!await adminWrites()){if(valid())setMessage('管理寫入未開啟。');return;}
      if(!valid())return;
      const before=extended && api.getItem ? await api.getItem(intent.item.id,{signal:ctrl.signal})
        : (await api.listItems({state:'open',limit:50},{signal:ctrl.signal})).find(it=>it.id===intent.item.id);
      if(!before||!sameReviewItem(before,intent.item))throw new AppError('conflict','候選狀態或證據已變更；請重新讀取再決定。');
      if(!valid())return;
      sending=true;
      const result=await api.decide(intent.item.id,intent.decision,note.trim(),{signal:ctrl.signal},intent.item.evidenceVersion??null);
      if(!valid())return;
      if(result.kind==='ambiguous'){setUnknown(intent.item.id);setMessage('結果未知；停止重送。請使用「查證原項目狀態」或讀取已接受／拒絕清單查證。');}
      else {setMessage('後端已確認 '+stateLabel[result.value.state]);setDrafts(old=>{const next={...old};delete next[draftKey];return next;});}
    }catch(e){
      if(valid()){
        const error=safeError(e);
        if(sending&&['acceptance_unknown','unavailable','timeout','offline','canceled','unknown'].includes(error.code))setUnknown(intent.item.id);
        setMessage(error.message);
      }
    }finally{
      if(lock.current===ctrl){lock.current=null;setBusy(false);await reload(filter,data?.cursor);}
    }
  }
  return <div className="operations-workspace review-workspace">
    <PageHeader eyebrow="PROCESSING / REVIEW" title="審核中心" description="比較候選實體、來源證據與狀態；只提交明確的人工決策。"/>
    {duplicates}
    <WrappingTabs label="審核工作區" items={tabs} selected={tab} onSelect={value=>{if(!busy){setTab(value);setChoice(null);evidence.clear();}}}/>
    {unknown&&<p role="alert" className="panel panel-body">待查證項目：{unknown}。需查證其終態，未確認前停止其他審核決策。{extended&&api?.getItem&&<button type="button" className="button small-button" disabled={verifying} onClick={()=>void verifyUnknown()}>{verifying?'查證中…':'查證原項目狀態'}</button>}</p>}
    {tab==='review'&&<section className="panel panel-body">
      <CompactToolbar label="審核清單"><WrappingTabs label="審核狀態" items={states} selected={filter} onSelect={switchFilter}/>
        {extended&&<><select aria-label="審核類型" value={kindFilter} disabled={busy} onChange={e=>{const v=e.target.value;if(v===''||v==='entity_merge'||v==='entity_link'){setKindFilter(v);switchFilter(filter);}}}>
          <option value="">全部類型</option>
          <option value="entity_merge">實體合併候選</option>
          <option value="entity_link">實體關聯候選</option>
        </select>
        <select aria-label="排序方式" value={order} disabled={busy} onChange={e=>{const v=e.target.value;if(v==='oldest'||v==='newest'){setOrder(v);switchFilter(filter);}}}>
          <option value="oldest">最舊優先</option>
          <option value="newest">最新優先</option>
        </select>
        <label title="只讀取清單不會消除標記。核准或拒絕才會確認已審閱這份證據。">
          <input type="checkbox" checked={unreadOnly} disabled={busy} onChange={e=>{showUnread(e.target.checked);switchFilter(filter);}}/>只看我尚未決定的證據
        </label></>}
        <button type="button" className="button primary" disabled={!api||busy||read.state.phase==='loading'} onClick={()=>void reload(filter)}>讀取審核</button>
        {data?.next&&<button className="button" disabled={busy} onClick={()=>void reload(filter,data.next)}>下一頁</button>}
      </CompactToolbar>
      <p className="small muted">管理讀取權限及本機管理寫入分開核對；本頁最多讀取 50 筆，不是全部審核紀錄。</p>
      {!api&&<Notice>離線模式：審核能力未開放，不送出任何管理請求。</Notice>}
      {read.state.phase==='loading'&&<Loading/>}{read.state.phase==='error'&&<p role="alert">{read.state.message}</p>}{message&&<p role="status">{message}</p>}
      <p>管理寫入：<Badge tone={allowed?'good':'disabled'}>{allowed?'本機允許嘗試（後端仍授權）':'尚未確認／未開放'}</Badge></p>
      {data&&<SummaryStrip label="本頁候選" compact items={[{id:'items',label:'本頁項目',value:items.length},{id:'merge',label:'合併',value:items.filter(i=>i.kind==='entity_merge').length},{id:'link',label:'關聯',value:items.filter(i=>i.kind==='entity_link').length}]}/>}
    </section>}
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
          <CompactToolbar label="審核決策">{(['approve','reject'] as const).map(decision=><button type="button" key={decision} className="button" disabled={!allowed||busy||!!unknown||current.state!=='open'} onClick={()=>{setChoice({item:current,decision});}}>{decision==='approve'?'接受':'拒絕'}</button>)}</CompactToolbar>
          {choice&&sameReviewItem(choice.item,current)&&<section className="operations-confirm" aria-label="確認審核"><h3>確認{choice.decision==='approve'?'接受':'拒絕'}候選</h3><p>將影響上述實體關聯；提交前重新核對目前候選狀態與證據。</p><PropertyList items={[[ 'Review ID',current.id],['候選 A',current.nodeA||'未提供'],['候選 B',current.nodeB||'未提供']]}/><label>備註（最多 512 bytes）<input maxLength={512} value={note} disabled={busy} onChange={e=>setNote(e.target.value)}/></label>{!validReviewNote(note)&&<p role="alert">備註須為單行且不超過 512 bytes。</p>}<CompactToolbar label="確認決策"><button type="button" className="button primary" disabled={busy||!allowed||!!unknown||!validReviewNote(note)} onClick={()=>void decide()}>確認一次</button><button type="button" className="button" disabled={busy} onClick={()=>setChoice(null)}>返回</button></CompactToolbar></section>}
        </section>
      </div>}
    </>}
    {viewer.session&&<FloatingImageViewer session={viewer.session} ratingDisplay={ratingDisplay} onClose={viewer.close} onDetail={viewer.openDetail} visibility={visibility}/>}
  </div>;
}
