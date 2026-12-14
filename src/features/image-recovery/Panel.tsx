import { useCallback,useEffect,useRef,useState,type ReactNode } from 'react';
import { Link } from '../../shared/navigation.tsx';
import { useRequest } from '../../shared/use-request.ts';
import { safeError } from '../../core/errors.ts';
import { PageHeader } from '../../shared/ui/common.tsx';
import { useRecovery } from './context.tsx';
import { checkIntent,isCurrent,makeIntent,processingHref,repairStages,hasJobIssues } from './model.ts';
import { runRepairBatch,type BatchUpdate } from './batch.ts';
import type { RecoveryAPI,RecoveryIntent,ProcessingStage } from './live.ts';
import type { Job } from '../jobs/index.ts';
import './panel.css';

const names:Record<string,string>={image_relationships:'圖片關聯',attributes:'影像屬性',ingestion:'入庫',security:'安全檢查',vision:'視覺分析',content_rating:'內容分級',embed_image:'影像向量',embed_semantic:'語意向量',embed_affective:'氛圍向量',embed_subject:'主體向量',embed_enriched:'融合向量',region_detect:'區域偵測',embed_region:'區域向量',compare_select:'比較候選',snapshot:'語意快照'};
const states:Record<string,string>={failed:'失敗',succeeded:'完成',pending:'等待安排',queued:'排隊中',running:'執行中',retry_wait:'等待重試',canceled:'已取消',cancel_requested:'取消確認中',superseded:'已取代'};
const relations:Record<string,string>={PIXEL_EQUIVALENT:'像素相同',METADATA_VARIANT_OF:'Metadata 變體',FORMAT_VARIANT_OF:'格式變體',RESOLUTION_VARIANT_OF:'解析度變體',COMPRESSION_VARIANT_OF:'壓縮變體',CROP_OF:'裁切候選',SIMILAR_VISUAL:'視覺相似'};
const name=(s:string)=>names[s]??s;
const state=(s:string)=>states[s]??s;
const results:Record<string,string>={available:'有效成果可用',missing:'未有有效成果',unknown:'成果未確認',unavailable:'目前不可用'};
const issue=(s:ProcessingStage)=>s.latest?.state==='failed'||s.latest?.state==='retry_wait'||s.result==='missing'||s.result==='unavailable';
const repairKey=(intent:RecoveryIntent)=>intent.key;
type Scope={assetId:string;revision:number;sourceJob?:Job;disabled?:boolean;onBusyChange?:(busy:boolean)=>void;onChanged?:()=>void};
export function ProcessingWorkspace({assetId,revision,back,advanced}:{assetId:string;revision:number;back?:ReactNode;advanced?:ReactNode}){
  const {api,enabled}=useRecovery();
  const [tab,setTab]=useState<'stages'|'history'|'advanced'>('stages');
  return <div className="operations-workspace">
    {back??<Link className="text-link" href="/jobs">返回 Jobs</Link>}
    <PageHeader eyebrow="PROCESSING / 圖片處理" title="圖片處理工作區" description={'Revision '+revision} action={<Link className="button" href={'/asset/'+encodeURIComponent(assetId)+'?revision='+revision}>圖片詳細資料</Link>}/>
    {!api||!enabled?<p role="status">尚未取得 Processing API 或模組未啟用。</p>:<>
      <nav className="inspector-tabs" aria-label="Processing 分頁">
        <button type="button" aria-pressed={tab==='stages'} onClick={()=>setTab('stages')}>處理與重試</button>
        <button type="button" aria-pressed={tab==='history'} onClick={()=>setTab('history')}>工作紀錄</button>
        {advanced&&<button type="button" aria-pressed={tab==='advanced'} onClick={()=>setTab('advanced')}>進階操作</button>}
      </nav>
      <section hidden={tab!=='stages'} className="panel panel-body"><RecoveryBody key={assetId+':'+revision} api={api} assetId={assetId} revision={revision}/></section>
      {tab==='history'&&<section className="panel panel-body"><JobHistory api={api} assetId={assetId} revision={revision}/></section>}
      {tab==='advanced'&&<section className="panel panel-body">{advanced}</section>}
    </>}
  </div>;
}
export function StepRepairPanel(props:Scope){
  const {api,enabled}=useRecovery();
  return <section className="panel panel-body" aria-label="失敗階段修復">
    {api&&enabled?<RecoveryBody key={props.assetId+':'+props.revision+':'+props.sourceJob?.id} api={api} {...props}/>:<p>階段重試不可用：尚未確認 Processing API。</p>}
  </section>;
}
function RecoveryBody({api,assetId,revision,sourceJob,disabled=false,onBusyChange,onChanged}:{api:RecoveryAPI}&Scope){
  const status=useRequest(useCallback((signal:AbortSignal)=>api.processing(assetId,{signal}),[api,assetId]));
  const current=status.phase==='success'&&isCurrent(status.data,assetId,revision)?status.data:null;
  const [choice,setChoice]=useState<readonly RecoveryIntent[]|null>(null);
  const [message,setMessage]=useState(''),[job,setJob]=useState<string|null>(null),[busy,setBusy]=useState(false);
  const [updates,setUpdates]=useState<BatchUpdate[]>([]);
  const [unresolved,setUnresolved]=useState<RecoveryIntent|null>(()=>api.pending(assetId));
  const running=useRef<AbortController|null>(null);
  const live=useRef(true);
  useEffect(()=>{live.current=true;return()=>{live.current=false;running.current?.abort();};},[]);
  const refresh=status.refresh;
  useEffect(()=>{if(!current?.busy||busy)return;const timer=window.setTimeout(refresh,6000);return()=>window.clearTimeout(timer);},[current,busy,refresh]);
  const allowed=!!current&&!current.busy&&!current.blocked&&current.storage==='stored'&&!busy&&!disabled&&!unresolved;
  const candidates=current?repairStages(current,sourceJob?.id):[];
  const visibleStages=current?(sourceJob?current.stages.filter(s=>s.latest?.jobId===sourceJob.id&&s.latest.state==='failed'):current.stages):[];
  const historical=sourceJob?.steps?.filter(s=>s.state==='failed'&&!visibleStages.some(stage=>stage.latest?.stepId===s.id))??[];
  const select=(stage:ProcessingStage,mode:'retry'|'reprocess')=>{
    if(!current||!allowed||running.current||api.pending(assetId))return;
    const intent=makeIntent(current,stage,mode,crypto.randomUUID());if(intent)setChoice([intent]);
  };
  function selectBatch(){
    if(!current||!allowed||running.current||api.pending(assetId))return;
    const intents=candidates.flatMap(s=>{const i=makeIntent(current,s,'retry',crypto.randomUUID());return i?[i]:[];});
    if(intents.length)setChoice(intents);
  }
  async function execute(intents:readonly RecoveryIntent[],replay=false){
    if(running.current||disabled||!intents.length||(!replay&&(!allowed||api.pending(assetId))))return;
    const ctrl=new AbortController();running.current=ctrl;setBusy(true);onBusyChange?.(true);setChoice(null);setMessage('');setJob(null);setUpdates([]);
    try{
      if(intents.length===1){
        const intent=intents[0];
        if(!replay){
          const fresh=await api.processing(assetId,{signal:ctrl.signal});
          if(ctrl.signal.aborted)return;
          const reason=checkIntent(fresh,intent);if(reason){setMessage(reason);return;}
        }
        const result=await api.submit(intent);
        if(live.current&&!ctrl.signal.aborted){setJob(result.id);setMessage('工作已受理，並非處理完成。');}
      }else{
        await runRepairBatch(intents,{
          read:()=>api.processing(assetId,{signal:ctrl.signal}),
          submit:api.submit,job:id=>api.job(id,{signal:ctrl.signal}),pending:()=>!!api.pending(assetId),
          pause:()=>new Promise<void>(resolve=>window.setTimeout(resolve,2000)),
        },ctrl.signal,update=>setUpdates(old=>[...old.filter(u=>u.intent.key!==update.intent.key),update]));
        if(live.current&&!ctrl.signal.aborted)setMessage('批次流程已停止或完成。未列為已受理的項目沒有自動重送；請核對最新狀態。');
      }
    }catch(e){if(live.current)setMessage(safeError(e).message);}
    finally{if(running.current===ctrl){running.current=null;if(live.current){setBusy(false);onBusyChange?.(false);setUnresolved(api.pending(assetId));refresh();onChanged?.();}}}
  }
  const selectionValid=!!choice&&!!current&&allowed&&choice.every(i=>checkIntent(current,i)===null);
  function row(s:ProcessingStage){
    const canRetry=!!s.latest&&s.latest.state==='failed';
    const mode=canRetry?'retry':'reprocess';
    const action=s[mode];
    return <li key={s.capability} className="processing-stage-row" data-issue={issue(s)}>
      <div className="processing-stage-main"><strong>{name(s.capability)}</strong><span className="small muted">{s.latest?state(s.latest.state):'尚無執行紀錄'} · {results[s.result]??s.result}</span></div>
      <div className="processing-stage-actions">
        {(!sourceJob||canRetry)&&<button type="button" className="button small-button" disabled={!allowed||!action.supported||!action.allowed} onClick={()=>select(s,mode)}>{canRetry?'重試':'重新處理'}</button>}
        <details className="processing-stage-details"><summary>詳細</summary>
          {s.latest&&<p><Link href={'/jobs/'+s.latest.jobId}>來源工作</Link> · Attempt {s.latest.attempt}/{s.latest.maxAttempts}{s.latest.errorCode?' · '+s.latest.errorCode:''}</p>}
          {s.resultProfile&&<p>Profile: {s.resultProfile}</p>}
          {action.reason&&<p>{action.reason}</p>}
          {!sourceJob&&canRetry&&<button type="button" className="button small-button" disabled={!allowed||!s.reprocess.allowed||!s.reprocess.supported} onClick={()=>select(s,'reprocess')}>以目前設定重新處理</button>}
        </details>
      </div>
      {(!action.supported||!action.allowed)&&<span className="small muted processing-stage-reason">{action.reason??'後端未開放此操作'}</span>}
    </li>;
  }
  return <div className="recovery-content">
    <div className="processing-section-heading"><h2>{sourceJob?'失敗階段修復':'處理階段'}</h2><div className="button-row">
      <button type="button" className="button small-button" disabled={busy} onClick={refresh}>重新讀取</button>
      <button type="button" className="button small-button" disabled={!allowed||candidates.length===0} onClick={selectBatch}>批次重試{candidates.length?' ('+candidates.length+')':''}</button>
    </div></div>
    {status.phase==='loading'&&<p role="status">讀取處理狀態…</p>}
    {status.phase==='error'&&<p role="status">{status.error.message}（重試資格未確認）</p>}
    {status.phase==='success'&&!current&&<p>圖片 Revision 已變更，歷史版本不可直接重試。</p>}
    {current&&<>
      {current.blocked&&<p className="small muted">{current.blocked}</p>}
      {current.busy&&<p role="status">此圖片有工作進行中；待後端完成後才能重試其他階段。</p>}
      {visibleStages.filter(issue).length>0?<ul className="processing-stage-list">{visibleStages.filter(issue).map(row)}</ul>:<p>沒有回報目前需要處理的異常階段。</p>}
      {!sourceJob&&visibleStages.some(s=>!issue(s))&&<details className="processing-other-stages"><summary>其他階段（{visibleStages.filter(s=>!issue(s)).length}）</summary><ul className="processing-stage-list">{visibleStages.filter(s=>!issue(s)).map(row)}</ul></details>}
    </>}
    {historical.length>0&&<details><summary>原工作其餘失敗階段（{historical.length}，無已確認的修復資格）</summary><ul>{historical.map((s,i)=><li key={s.id??i}>{name(s.name)} · {s.errorCode??'失敗'} <button type="button" className="button small-button" disabled>重試</button></li>)}</ul><p className="small muted">目前狀態未將此原始 Step 宣告為可修復來源；不可推測或重跑歷史版本。</p></details>}
    {sourceJob&&<Link className="text-link" href={processingHref(assetId,revision)}>查看此圖片的所有處理階段與歷史</Link>}
    {choice&&<div className="recovery-confirm" role="group" aria-label="確認階段操作"><strong>{choice.length>1?'確認依序批次重試':'確認'+(choice[0].mode==='retry'?'修復':'重新處理')}</strong>
      <p>{choice.map(i=>name(i.capability)).join('、')}</p>
      <p className="small">影響階段：{[...new Set(choice.flatMap(i=>current?.stages.find(s=>s.capability===i.capability)?.[i.mode].affected??[]))].map(name).join('、')||'以後端方案為準'}。不會先刪除有效成果；可能產生 AI 費用，仍受外傳授權與預算限制。批次逐項等待、重新查證資格，遇到失敗或未知停止。</p>
      <div className="button-row"><button type="button" className="button primary" disabled={!selectionValid} onClick={()=>void execute(choice)}>確認提交</button><button type="button" className="button" onClick={()=>setChoice(null)}>取消</button></div>
    </div>}
    {busy&&<p role="status">正在提交或核對修復工作。離開頁面會停止後續批次提交，已受理工作仍由後端執行。</p>}
    {unresolved&&<div className="recovery-confirm"><p>受理結果未知；只允許用原 Idempotency-Key 查證。</p><button type="button" className="button" disabled={busy||disabled} onClick={()=>void execute([unresolved],true)}>使用原識別碼查證／提交</button></div>}
    {message&&<p role="status">{message}</p>}{job&&<Link href={'/jobs/'+job}>查看已受理工作</Link>}
    {updates.length>0&&<ul className="processing-stage-list">{updates.map(u=><li key={repairKey(u.intent)} className="processing-stage-row"><span>{name(u.intent.capability)} · {u.message}</span>{u.jobId&&<Link href={'/jobs/'+u.jobId}>查看工作</Link>}</li>)}</ul>}
  </div>;
}
function JobHistory({api,assetId,revision}:{api:RecoveryAPI;assetId:string;revision:number}){
  const [cursor,setCursor]=useState<string|undefined>(undefined);
  const history=useRequest(useCallback((signal:AbortSignal)=>api.history(assetId,revision,cursor,{signal}),[api,assetId,revision,cursor]));
  return <div className="recovery-content"><div className="processing-section-heading"><h2>工作紀錄</h2><button className="button small-button" onClick={history.refresh}>重新讀取</button></div>
    {history.phase==='loading'?<p>讀取中…</p>:history.phase==='error'?<p role="status">{history.error.message}</p>:<>
      {history.data.items.length===0?<p>沒有此版本的工作紀錄。</p>:<ul className="processing-stage-list">{history.data.items.map(j=><li className="processing-stage-row" key={j.id}><div className="processing-stage-main"><Link href={'/jobs/'+j.id+(hasJobIssues(j)?'?tab=failures':'')}>{j.plan}</Link><span className="small muted">{j.createdAt??'時間未取得'} · {j.state==='succeeded'&&hasJobIssues(j)?'部分完成':state(j.state)}</span></div><Link className="button small-button" href={'/jobs/'+j.id+(hasJobIssues(j)?'?tab=failures':'')}>{hasJobIssues(j)?'查看異常':'查看工作'}</Link></li>)}</ul>}
      <div className="button-row"><button className="button small-button" disabled={!cursor} onClick={()=>setCursor(undefined)}>第一頁</button><button className="button small-button" disabled={!history.data.next} onClick={()=>setCursor(history.data.next??undefined)}>下一頁</button></div>
    </>}
  </div>;
}
export function RelatedImages({assetId,revision}:{assetId:string;revision:number}){
  const {api}=useRecovery(),[open,setOpen]=useState(false);
  return <details onToggle={e=>setOpen(e.currentTarget.open)}><summary>關聯圖片</summary>{open&&api&&<RelatedList api={api} assetId={assetId} revision={revision}/>}</details>;
}
function RelatedList({api,assetId,revision}:{api:RecoveryAPI;assetId:string;revision:number}){
  const [cursor,setCursor]=useState<string|undefined>(undefined);
  const rel=useRequest(useCallback((signal:AbortSignal)=>api.relationships(assetId,cursor,{signal}),[api,assetId,cursor]));
  return <div className="recovery-content">{rel.phase==='loading'?<p>讀取中…</p>:rel.phase==='error'?<p className="muted">{rel.error.message}</p>:rel.data.revision!==revision?<p>歷史版本不顯示目前版本的關聯。</p>:<>
    {rel.data.items.length===0?<p>{rel.data.state==='not_computed'?'尚無關聯分析':'目前沒有可見關聯'}</p>:<ul className="processing-stage-list">{rel.data.items.map(e=><li key={e.id}><Link href={'/asset/'+e.assetId+'?revision='+e.revision}>{relations[e.relation]??e.relation}</Link></li>)}</ul>}
    <div className="button-row"><button className="button small-button" disabled={!cursor} onClick={()=>setCursor(undefined)}>第一頁</button><button className="button small-button" disabled={!rel.data.next} onClick={()=>setCursor(rel.data.next??undefined)}>下一頁</button></div>
  </>}</div>;
}
