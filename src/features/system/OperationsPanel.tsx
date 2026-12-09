import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { safeError } from '../../core/errors.ts';
import { useRequest } from '../../shared/use-request.ts';
import { Badge, formatBytes, Loading, Notice, OfflineState } from '../../shared/ui/common.tsx';
import { CollapsibleSection, DisclosureGroup, PropertyList, SummaryStrip, TechnicalDetails, TreeView, type HierarchyNode } from '../../shared/ui/Information.tsx';
import { workerNeedsAttention } from './presentation.ts';
import { Link } from '../../shared/navigation.tsx';
import type { OperationsAPI } from './operations.ts';
import { proposalStates, usageWindows } from './operations-model.ts';
import type { Incident, Proposal, ProposalState, Usage, UsageWindow, WorkerOverview, WritebackStatus } from './operations-model.ts';

const display = (v: string|number|null|undefined): string => v == null ? '未確認' : String(v);
const yesNo = (v:boolean|null|undefined):string => v===true?'是':v===false?'否':'未確認';
const bytes = (v:number|null):string => v===null?'未確認':formatBytes(v);
function Fields({items}:{items:readonly (readonly [string,ReactNode])[]}) {
  return <PropertyList items={items} />;
}
function Section({title,reload,children}:{title:string;reload:()=>void;children:ReactNode}) {
  return <section className="panel panel-body"><div className="button-row"><h2>{title}</h2><button type="button" className="button" onClick={reload}>重新讀取</button></div>{children}</section>;
}
function Counts({items}:{items:readonly {key:string;count:number}[]}) {
  return items.length?<Fields items={items.map(i=>[i.key,i.count] as const)}/>:<p className="muted small">沒有回報分類數量。</p>;
}
function UsageFields({data}:{data:Usage}) {
  return <SummaryStrip label="使用量與費用" items={[
    { id:'requests', label:'Requests', value:display(data.requests), detail:`成功 / 失敗 ${display(data.succeeded)} / ${display(data.failed)}；未知 / 未送出 ${display(data.unknown)} / ${display(data.notSent)}` },
    { id:'actual', label:'實際回報 USD', value:display(data.actual) },
    { id:'estimated', label:'估計 USD（未回報實際成本）', value:display(data.estimated) },
    { id:'unknown', label:'成本未知請求', value:display(data.unknownCost), detail:'未知成本不等於免費' },
    { id:'free', label:'免費模型請求', value:display(data.free) },
  ]}/>;
}
export function ProvidersPanel({api}:{api:OperationsAPI}) {
  const ai=useRequest(useCallback((signal:AbortSignal)=>api.readAI({signal}),[api]));
  const spaces=useRequest(useCallback((signal:AbortSignal)=>api.readSpaces({signal}),[api]));
  const [window,setWindow]=useState<UsageWindow>('24h');
  const usage=useRequest(useCallback((signal:AbortSignal)=>api.readUsage(window,{signal}),[api,window]));
  return <>
    <Section title="AI Capabilities / Budget" reload={ai.refresh}>{ai.phase==='loading'?<Loading/>:ai.phase==='error'?<OfflineState compact error={ai.error} retry={ai.refresh}/>:<>
      <p>AI 啟用：{yesNo(ai.data.plans.enabled)} · {display(ai.data.generatedAt)}</p><p>預設上傳方案：{display(ai.data.plans.defaultPlan)}</p>
      <SummaryStrip label="AI 概況" items={[
        {id:'ready',label:'回報就緒',value:ai.data.capabilities.filter(c=>c.configured&&c.ready).length},
        {id:'blocked',label:'已配置但未就緒',value:ai.data.capabilities.filter(c=>c.configured&&!c.ready).length},
        {id:'unconfigured',label:'未配置',value:ai.data.capabilities.filter(c=>!c.configured).length},
        {id:'plans',label:'可選上傳方案',value:ai.data.plans.plans.filter(p=>p.available).length},
      ]}/>
      <CollapsibleSection title="可執行方案" summary={`${ai.data.plans.plans.length} 筆方案`} defaultOpen><ul className="operations-list">{ai.data.plans.plans.map(p=><li key={p.version}><div className="operations-toolbar"><strong>{p.version}</strong><Badge tone={p.available?'good':'neutral'}>{p.available?'可選':p.reason}</Badge></div></li>)}</ul></CollapsibleSection>
      <h3>AI 能力</h3><DisclosureGroup label="AI capabilities" items={ai.data.capabilities.map((c,i)=>({
        id:`${c.name??'unknown'}:${i}`,title:<>{display(c.name)} <Badge tone={c.configured&&c.ready?'good':c.configured?'warning':'neutral'}>{!c.configured?'未配置':c.ready?'回報就緒':'未就緒'}</Badge></>,
        summary:[c.model,c.blockedCode].filter(Boolean).join(' · ')||'—',defaultOpen:c.configured&&!c.ready,
        children:<Fields items={[[ 'Profile',display(c.profile)],['Model',display(c.model)],['Connection',display(c.connection)],['Blocked code',display(c.blockedCode)]]}/>,
      }))}/>
      <TechnicalDetails title="Search defaults" summary={ai.data.search?`Text query: ${yesNo(ai.data.search.textQuery)}`:'尚未取得'}>{ai.data.search?<Fields items={[
        ['Text query',yesNo(ai.data.search.textQuery)],['Space',display(ai.data.search.space)],['Query profile',display(ai.data.search.profile)],['Rerank profile',display(ai.data.search.rerank)],
      ]}/>:<p>尚未取得。</p>}</TechnicalDetails>
      <h3>Budget accounts</h3>{ai.data.budgets===null?<p>未取得 Budget 資料。</p>:!ai.data.budgets.length?<p>沒有回報預算帳戶。</p>:<DisclosureGroup label="Budget accounts" items={ai.data.budgets.map((b,i)=>({
        id:`${b.account??'unknown'}:${i}`,title:<>{display(b.account)} <Badge tone={b.available===true?'good':b.available===false?'warning':'neutral'}>可接受新預留：{yesNo(b.available)}</Badge></>,
        summary:`Remaining USD ${display(b.remaining)} · Unresolved USD ${display(b.unresolved)} · Unknown reservations ${display(b.unknownReservations)}`,
        defaultOpen:b.available!==true||b.unknownReservations===null||b.unknownReservations>0,
        children:<Fields items={[
          ['Cap USD',display(b.cap)],['Settled USD',display(b.settled)],['Reserved USD',display(b.reserved)],['Unresolved USD',display(b.unresolved)],['Remaining USD',display(b.remaining)],['Paid attempts / maximum',`${display(b.attempts)} / ${display(b.maxAttempts)}`],['Open / unknown reservations',`${display(b.openReservations)} / ${display(b.unknownReservations)}`],
        ]}/>,
      }))}/>}<Notice>以後端 Decimal 金額與預留狀態為準。Unresolved 不是免費；未提供欄位不補零。就緒不等於真實模型推論已通過。</Notice>
    </>}</Section>
    <Section title="Registered vector spaces" reload={spaces.refresh}>{spaces.phase==='loading'?<Loading/>:spaces.phase==='error'?<OfflineState compact error={spaces.error} retry={spaces.refresh}/>:<>
      {!spaces.data.spaces.length&&<p>沒有回報已註冊的空間。</p>}<DisclosureGroup label="Registered vector spaces" items={spaces.data.spaces.map((s,i)=>({id:`${s.id??'unknown'}:${i}`,title:display(s.id),summary:`${display(s.metric)} · ${display(s.dimension)}d · ${s.members.length} members`,children:<Fields items={s.members.map(m=>[display(m.profile),`${display(m.role)} · ${m.scopes.join(', ')||'未確認'}`] as const)}/> }))}/><p>Rerank Profiles: {spaces.data.rerankProfiles.join(', ')||'無回報'}</p><p className="muted small">註冊成員不代表目前可送請求；此 API 未提供完整的 Adaptive role 對應或逐 Asset 有效向量清單。</p>
    </>}</Section>
    <Section title="Provider usage (admin)" reload={usage.refresh}><label>統計期間<select value={window} onChange={e=>{const v=usageWindows.find(w=>w===e.target.value);if(v)setWindow(v);}}>{usageWindows.map(w=><option key={w}>{w}</option>)}</select></label>
      {usage.phase==='loading'?<Loading/>:usage.phase==='error'?<OfflineState compact error={usage.error} retry={usage.refresh}/>:<>
        <p>{usage.data.window} · {display(usage.data.generatedAt)}</p><UsageFields data={usage.data.totals}/>
        <DisclosureGroup label="Profile usage" items={usage.data.profiles.map(p=>({id:p.id,title:p.id,summary:`${display(p.capability)} · ${display(p.model)} · ${display(p.usage.requests)} requests · 成本未知 ${display(p.usage.unknownCost)}`,defaultOpen:p.usage.unknownCost!==null&&p.usage.unknownCost>0,children:<><p>Version: {display(p.version)}</p><UsageFields data={p.usage}/></>}))}/>
        {usage.data.unprofiled&&<TechnicalDetails title="未歸屬 Profile 的請求" summary={`成本未知 ${display(usage.data.unprofiled.unknownCost)}`}><UsageFields data={usage.data.unprofiled}/></TechnicalDetails>}
        <p className="muted small">不合併實際與估計為已結算金額，也不顯示 Provider 原始配置、憑證及端點。</p>
      </>}
    </Section>
  </>;
}
function WorkerTree({ workers }: { workers: WorkerOverview['workers'] }) {
  const groups = new Map<string | null, WorkerOverview['workers']>();
  for (const worker of workers) {
    const group = groups.get(worker.role) ?? [];
    group.push(worker);
    groups.set(worker.role, group);
  }
  const nodes: HierarchyNode[] = [...groups].map(([role, group]) => {
    const states = new Map<string, number>();
    for (const worker of group) states.set(display(worker.status), (states.get(display(worker.status)) ?? 0) + 1);
    return {
      id: `role:${role ?? ''}`, title: display(role),
      summary: `${group.length} instances · ${[...states].map(([state,n])=>`${state} ${n}`).join(' · ')} · stale ${group.filter(w=>w.stale===true).length} · 心跳狀態未知 ${group.filter(w=>w.stale===null).length}`,
      defaultOpen: group.some(workerNeedsAttention),
      children: group.map(w => ({
        id: w.id, title: w.id,
        summary: `${display(w.status)} · active ${display(w.active)} · stale ${yesNo(w.stale)}`,
        defaultOpen: workerNeedsAttention(w),
        content: <><Fields items={[
          ['Role',display(w.role)],['Instance',w.id],['Last heartbeat',display(w.lastSeen)],['Oldest started',display(w.oldestStarted)],['Lease expiry',display(w.leaseExpires)],
        ]}/>{w.checks.map((c,i)=><p key={i}>{display(c.name)} · {display(c.status)} / {display(c.code)} · {display(c.duration)} ms · required {yesNo(c.required)}</p>)}</>,
      })),
    };
  });
  return <TreeView label="Worker 角色及實例" nodes={nodes} />;
}
export function StoragePanel({api}:{api:OperationsAPI}) {
  const result=useRequest(useCallback((signal:AbortSignal)=>api.readStorage({signal}),[api]));
  return <>
    <Section title="Storage / Integrity (admin)" reload={result.refresh}>{result.phase==='loading'?<Loading/>:result.phase==='error'?<OfflineState compact error={result.error} retry={result.refresh}/>:<>
      <p>Observed: {display(result.data.generatedAt)}</p>
      <SummaryStrip label="儲存摘要" items={[
        {id:'quarantined',label:'隔離',value:display(result.data.integrity.quarantined)},{id:'orphaned',label:'孤立項目',value:display(result.data.integrity.orphaned)},{id:'delete',label:'待處理刪除意圖',value:display(result.data.integrity.deletionIntents)},
        {id:'staging',label:'Staging 使用／上限',value:`${bytes(result.data.staging.used)} / ${bytes(result.data.staging.quota)}`},{id:'artifacts',label:'Artifact 大小',value:bytes(result.data.artifacts.total)},{id:'free',label:'Volume 可用容量',value:bytes(result.data.artifacts.filesystem?.free??null)},
      ]}/>
      <CollapsibleSection title="Integrity / Storage states" summary={`Last scan: ${display(result.data.integrity.lastScanAt)}`} defaultOpen={(result.data.integrity.quarantined??0)>0||(result.data.integrity.orphaned??0)>0||(result.data.integrity.deletionIntents??0)>0}><h3>Integrity</h3><Counts items={result.data.integrity.states}/><h3>Storage states</h3><Counts items={result.data.storageStates}/></CollapsibleSection>
      <TechnicalDetails title="Staging" summary={`Enabled: ${yesNo(result.data.staging.enabled)} · Reserved: ${bytes(result.data.staging.reserved)}`}><Fields items={[
        ['Enabled',yesNo(result.data.staging.enabled)],['Quota',bytes(result.data.staging.quota)],['Used',bytes(result.data.staging.used)],['Reserved',bytes(result.data.staging.reserved)],['Retained inputs',display(result.data.staging.retainedInputs)],['Retained bytes',bytes(result.data.staging.retainedBytes)],
      ]}/></TechnicalDetails><TechnicalDetails title="Artifacts" summary={`${bytes(result.data.artifacts.total)} · ${result.data.artifacts.profiles.length} Profile 分類`}><Fields items={[
        ['Total',bytes(result.data.artifacts.total)],['Volume capacity',bytes(result.data.artifacts.filesystem?.total??null)],['Volume free',bytes(result.data.artifacts.filesystem?.free??null)],
      ]}/><Fields items={result.data.artifacts.profiles.map(p=>[display(p.profile),`${display(p.count)} items · ${bytes(p.bytes)}`] as const)}/></TechnicalDetails>
      <Notice>僅呈現後端快照，不能用數量推定某張圖片已完成安全檢查或允許刪除。</Notice>
    </>}</Section>
  </>;
}
export function WorkersPanel({api}:{api:OperationsAPI}){
  const workers=useRequest(useCallback((signal:AbortSignal)=>api.readWorkers({signal}),[api]));
  const [onlyIssues,setOnlyIssues]=useState(false);
  return <Section title="Workers / leases (admin)" reload={workers.refresh}>{workers.phase==='loading'?<Loading/>:workers.phase==='error'?<OfflineState compact error={workers.error} retry={workers.refresh}/>:<>
      <SummaryStrip label="Worker 摘要" items={[
        {id:'ready',label:'Ready（有效心跳）',value:workers.data.workers.filter(w=>w.status==='ready'&&w.stale===false).length},
        {id:'attention',label:'非就緒／心跳待確認',value:workers.data.workers.filter(workerNeedsAttention).length},
        {id:'stale',label:'Stale',value:workers.data.workers.filter(w=>w.stale===true).length},
        {id:'stopped',label:'Stopped',value:workers.data.workers.filter(w=>w.status==='stopped').length},
        {id:'leases',label:'未歸屬 Lease owner 筆數',value:display(workers.data.unattributed),detail:'非 active step 總數'},
      ]}/>
      <label className="checkbox-label"><input type="checkbox" checked={onlyIssues} onChange={e=>setOnlyIssues(e.target.checked)}/>只看非就緒或心跳待確認</label>
      {!workers.data.workers.length?<p>沒有 Worker 紀錄；不代表所有角色皆就緒。</p>:onlyIssues&&!workers.data.workers.some(workerNeedsAttention)?<p>本次回報沒有符合篩選條件的 Worker。</p>:<WorkerTree workers={onlyIssues?workers.data.workers.filter(workerNeedsAttention):workers.data.workers}/>}
      <p className="muted small">依目前回報的實例計數；Stale、Stopped 與非就緒分類可重疊。Stopped 的 worker 仍可能正在 drain；PostgreSQL、NATS 和 schema 檢查是已回報的心跳資料。</p>
    </>}</Section>;
}
type Action = Readonly<{kind:'settings';enabled:boolean;revision:number}> | Readonly<{kind:'proposal';item:Proposal;action:'approve'|'reject'}> | Readonly<{kind:'incident';item:Incident}>;
function actionText(a:Action):string {
  if(a.kind==='settings')return a.enabled?'啟用自動追加回寫；不會恢復已失效的舊工作。':'停用自動追加回寫；使舊的未送出工作失效，不能召回在途請求。';
  if(a.kind==='proposal')return `${a.action==='approve'?'核准':'拒絕'} ${a.item.op??'—'} ${a.item.tag??'—'} (#${a.item.postId})。${a.action==='reject'?'拒絕新增提案會留下永久 suppression。':'核准不等於標籤已寫入 Booru。'}`;
  return `解除事故 #${a.item.postId} 的凍結。必須已人工檢查／修復，系統不會自動補回遺失的標籤。`;
}
function WritebackSummary({data}:{data:WritebackStatus}) {
  return <><SummaryStrip label="回寫安全摘要" items={[
    {id:'enabled',label:'全域設定',value:data.enabled?'啟用':'停用'},{id:'effective',label:'實際安全狀態',value:display(data.effective)},{id:'sending',label:'允許送出',value:yesNo(data.sendingAllowed)},{id:'incidents',label:'未解決事故',value:display(data.openIncidents)},
  ]}/><p>Blocked reason: {display(data.blockedReason)} · Guard verified: {yesNo(data.guard?.verified)} · 要求已驗證 CAS: {yesNo(data.requiresVerifiedCAS)}</p>
  <TechnicalDetails title="回寫政策詳細資料"><Fields items={[
    ['設定 Revision',data.revision],['Guard version / verified',`${display(data.guard?.version)} / ${yesNo(data.guard?.verified)}`],['Guard checked at',display(data.guard?.checkedAt)],['Policy version',display(data.policyVersion)],['要求已驗證 CAS',yesNo(data.requiresVerifiedCAS)],['Mode',display(data.mode)],['Production',yesNo(data.production)],['Updated',display(data.updatedAt)],['Suppressions',display(data.suppressions)],['Applied origins',display(data.appliedOrigins)],
  ]}/><h3>Requests</h3><Counts items={data.requests}/><h3>Proposals</h3><Counts items={data.proposals}/></TechnicalDetails></>;
}
export function WritebackPanel({api}:{api:OperationsAPI}) {
  const access=useRequest(useCallback((signal:AbortSignal)=>api.readAdminWrites({signal}),[api]));
  const status=useRequest(useCallback((signal:AbortSignal)=>api.readWriteback({signal}),[api]));
  const [state,setState]=useState<ProposalState|'all'>('proposed');const [after,setAfter]=useState<string|null>(null);
  const proposals=useRequest(useCallback((signal:AbortSignal)=>api.listProposals(state,after,{signal}),[api,state,after]));
  const [open,setOpen]=useState(true);const incidents=useRequest(useCallback((signal:AbortSignal)=>api.listIncidents(open,{signal}),[api,open]));
  const [action,setAction]=useState<Action|null>(null),[note,setNote]=useState(''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>{pending.current?.abort();pending.current=null;},[]);
  const [reviewTab,setReviewTab]=useState<'proposals'|'incidents'>('proposals');
  const confirmationTitle=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{if(action)confirmationTitle.current?.focus();},[action]);
  const statusData=status.data;
  const proposalPage=proposals.data;
  const writable=access.phase==='success'&&access.data===true&&status.phase==='success';
  function reload(){access.refresh();status.refresh();proposals.refresh();incidents.refresh();setAction(null);setConfirmed(false);}
  function choose(a:Action){if(!writable||pending.current)return;setAction(a);setNote('');setConfirmed(false);setMessage('');}
  async function submit(){
    if(!action||!confirmed||!writable||pending.current)return;
    const ctrl=new AbortController();pending.current=ctrl;setBusy(true);setConfirmed(false);setMessage('');
    try{
      const ctx={signal:ctrl.signal};
      if(action.kind==='settings')await api.setWriteback(action.revision,action.enabled,true,ctx);
      else if(action.kind==='proposal')await api.decideProposal(action.item,action.action,note,true,ctx);
      else await api.resolveIncident(action.item,note,true,ctx);
      if(pending.current===ctrl)setMessage('後端已確認操作結果。以下重新讀取紀錄；核准不代表已送出。');
    }catch(e){if(pending.current===ctrl)setMessage(safeError(e).message+' 請核對最新紀錄；不會自動重送。');}
    finally{if(pending.current===ctrl){pending.current=null;setBusy(false);reload();}}
  }
  return <>
    <Notice>本頁使用可信任的本機管理工作區；管理寫入預設關閉，需在服務端設定 BOOELUO_WEB_ADMIN_WRITES=1 且有管理憑證。Backend 仍逐次檢查授權及安全政策。</Notice>
    <Section title="Writeback / global policy (admin)" reload={reload}>{status.phase==='loading'?<Loading/>:status.phase==='error'?<OfflineState compact error={status.error} retry={reload}/>:<><WritebackSummary data={status.data}/><button type="button" className="button" disabled={!writable||busy} onClick={()=>{if(statusData)choose({kind:'settings',enabled:!statusData.enabled,revision:statusData.revision});}}>{status.data.enabled?'停用自動回寫':'啟用自動回寫'}</button></>}
      <p>本機管理寫入：{writable?'可嘗試（仍由後端授權）':'未開放／未確認'}</p>{access.phase==='error'&&<p className="muted small">{access.error.message}</p>}
    </Section>
    {action&&<section className="panel panel-body" aria-label="確認管理操作"><h2 ref={confirmationTitle} tabIndex={-1}>確認操作</h2><p>{actionText(action)}</p>{action.kind!=='settings'&&<label>備註{action.kind==='incident'?'（必填）':''}<input value={note} disabled={busy} maxLength={512} onChange={e=>{setNote(e.target.value);setConfirmed(false);}}/></label>}
      <label className="checkbox-label"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>我已核對此目標及影響，確認提交。</label><div className="button-row"><button type="button" className="button primary" disabled={!confirmed||busy||!writable||(action.kind==='incident'&&!note.trim())} onClick={()=>void submit()}>提交一次</button><button type="button" className="button" disabled={busy} onClick={()=>setAction(null)}>取消</button></div></section>}
    <div className="operations-tabs" aria-label="回寫審核"><button type="button" aria-pressed={reviewTab==='proposals'} disabled={busy} onClick={()=>{setReviewTab('proposals');setAction(null);setConfirmed(false);}}>標籤提案</button><button type="button" aria-pressed={reviewTab==='incidents'} disabled={busy} onClick={()=>{setReviewTab('incidents');setAction(null);setConfirmed(false);}}>安全事故</button></div>
    <div hidden={reviewTab!=='proposals'}><Section title="Writeback proposals" reload={reload}><label>State<select value={state} disabled={busy} onChange={e=>{const v=e.target.value;setState(proposalStates.find(s=>s===v)??'all');setAfter(null);setAction(null);}}><option value="all">全部</option>{proposalStates.map(s=><option key={s}>{s}</option>)}</select></label>
      {proposals.phase==='loading'?<Loading/>:proposals.phase==='error'?<OfflineState compact error={proposals.error} retry={reload}/>:<>
        {!proposals.data.items.length&&<p>此頁沒有提案。</p>}{proposals.data.items.map(p=><details key={p.id}><summary>{display(p.op)} {display(p.tag)} · {p.state} · #{p.postId}</summary><p>{display(p.domain)} · {display(p.policy)} · Asset r{p.revision} / g{p.generation}</p><Link href={`/asset/${p.assetId}?revision=${p.revision}`}>查看 Asset（依 Client 授權）</Link><Fields items={[
          ['Proposal',p.id],['Snapshot',display(p.snapshotId)],['Expected change',display(p.expectedChange)],['Expected tags',p.expectedTags.join(' ')||'—'],['Attempt',display(p.attempt)],['Error',display(p.error)],['Updated',display(p.updatedAt)],
        ]}/>{p.state==='proposed'&&<div className="button-row"><button type="button" className="button" disabled={!writable||busy} onClick={()=>choose({kind:'proposal',item:p,action:'approve'})}>核准</button><button type="button" className="button" disabled={!writable||busy} onClick={()=>choose({kind:'proposal',item:p,action:'reject'})}>拒絕</button></div>}</details>)}
        <div className="button-row"><button type="button" className="button" disabled={!after||busy} onClick={()=>{setAfter(null);setAction(null);}}>第一頁</button><button type="button" className="button" disabled={!proposals.data.nextAfter||busy} onClick={()=>{setAfter(proposalPage?.nextAfter??null);setAction(null);}}>下一頁</button></div>
      </>}
    </Section></div>
    <div hidden={reviewTab!=='incidents'}><Section title="Writeback incidents" reload={reload}><label>事故篩選<select disabled={busy} value={open?'open':'all'} onChange={e=>{setOpen(e.target.value==='open');setAction(null);}}><option value="open">未解決</option><option value="all">全部（含已解決）</option></select></label>
      {incidents.phase==='loading'?<Loading/>:incidents.phase==='error'?<OfflineState compact error={incidents.error} retry={reload}/>:<>{!incidents.data.length&&<p>沒有回報此類事故。</p>}{incidents.data.map(i=><details key={i.id}><summary>#{i.postId} · {display(i.kind)} · {i.state}</summary><p>{i.tags.join(' ')||'—'} · {display(i.createdAt)}</p>{i.instance&&<Link href={`/posts/${encodeURIComponent(i.instance)}/${i.postId}`}>查看 Post（依 Client 授權）</Link>}{i.state==='open'&&<p><button className="button" type="button" disabled={!writable||busy} onClick={()=>choose({kind:'incident',item:i})}>人工處理後解除凍結</button></p>}</details>)}<p className="muted small">最多 100 筆；未列出的事故不代表不存在。</p></>}
    </Section></div>
    {message&&<p role="status">{message}</p>}
  </>;
}
