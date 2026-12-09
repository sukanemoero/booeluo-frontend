import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { safeError } from '../../core/errors.ts';
import { useRequest } from '../../shared/use-request.ts';
import { Badge, formatBytes, Loading, Notice, OfflineState } from '../../shared/ui/common.tsx';
import { PropertyList, SummaryStrip, TreeView, type HierarchyNode } from '../../shared/ui/Information.tsx';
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
      <ul className="data-list">{ai.data.plans.plans.map(p=><li key={p.version}><span>{p.version}</span><Badge tone={p.available?'good':'neutral'}>{p.available?'可選':p.reason}</Badge></li>)}</ul>
      {ai.data.capabilities.map((c,i)=><details key={i}><summary>{display(c.name)} · {c.ready?'回報就緒':c.configured?'未就緒':'未配置'}</summary><Fields items={[
        ['Profile',display(c.profile)],['Model',display(c.model)],['Connection',display(c.connection)],['Blocked code',display(c.blockedCode)],
      ]}/></details>)}
      <h3>Search defaults</h3>{ai.data.search?<Fields items={[
        ['Text query',yesNo(ai.data.search.textQuery)],['Space',display(ai.data.search.space)],['Query profile',display(ai.data.search.profile)],['Rerank profile',display(ai.data.search.rerank)],
      ]}/>:<p>尚未取得。</p>}
      <h3>Budget accounts</h3>{ai.data.budgets===null?<p>未取得 Budget 資料。</p>:!ai.data.budgets.length?<p>沒有回報預算帳戶。</p>:ai.data.budgets.map((b,i)=><details key={i} open><summary>{display(b.account)} · 可接受新預留：{yesNo(b.available)}</summary><Fields items={[
        ['Cap USD',display(b.cap)],['Settled USD',display(b.settled)],['Reserved USD',display(b.reserved)],['Unresolved USD',display(b.unresolved)],['Remaining USD',display(b.remaining)],['Paid attempts / maximum',`${display(b.attempts)} / ${display(b.maxAttempts)}`],['Open / unknown reservations',`${display(b.openReservations)} / ${display(b.unknownReservations)}`],
      ]}/></details>)}<Notice>以後端 Decimal 金額與預留狀態為準。Unresolved 不是免費；未提供欄位不補零。就緒不等於真實模型推論已通過。</Notice>
    </>}</Section>
    <Section title="Registered vector spaces" reload={spaces.refresh}>{spaces.phase==='loading'?<Loading/>:spaces.phase==='error'?<OfflineState compact error={spaces.error} retry={spaces.refresh}/>:<>
      {!spaces.data.spaces.length&&<p>沒有回報已註冊的空間。</p>}{spaces.data.spaces.map((s,i)=><details key={i}><summary>{display(s.id)} · {display(s.metric)} · {display(s.dimension)}d</summary><ul>{s.members.map((m,j)=><li key={j}>{display(m.profile)} · {display(m.role)} · {m.scopes.join(', ')||'未確認'}</li>)}</ul></details>)}<p>Rerank Profiles: {spaces.data.rerankProfiles.join(', ')||'無回報'}</p><p className="muted small">註冊成員不代表目前可送請求；此 API 未提供完整的 Adaptive role 對應或逐 Asset 有效向量清單。</p>
    </>}</Section>
    <Section title="Provider usage (admin)" reload={usage.refresh}><label>統計期間<select value={window} onChange={e=>{const v=usageWindows.find(w=>w===e.target.value);if(v)setWindow(v);}}>{usageWindows.map(w=><option key={w}>{w}</option>)}</select></label>
      {usage.phase==='loading'?<Loading/>:usage.phase==='error'?<OfflineState compact error={usage.error} retry={usage.refresh}/>:<>
        <p>{usage.data.window} · {display(usage.data.generatedAt)}</p><UsageFields data={usage.data.totals}/>
        {usage.data.profiles.map(p=><details key={p.id}><summary>{p.id} · {display(p.capability)} · {display(p.model)}</summary><p>Version: {display(p.version)}</p><UsageFields data={p.usage}/></details>)}
        {usage.data.unprofiled&&<details><summary>未歸屬 Profile 的請求</summary><UsageFields data={usage.data.unprofiled}/></details>}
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
      defaultOpen: group.some(w => w.stale === true || w.status !== 'ready'),
      children: group.map(w => ({
        id: w.id, title: w.id,
        summary: `${display(w.status)} · active ${display(w.active)} · stale ${yesNo(w.stale)}`,
        defaultOpen: w.stale === true || w.status !== 'ready',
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
  const workers=useRequest(useCallback((signal:AbortSignal)=>api.readWorkers({signal}),[api]));
  return <>
    <Section title="Storage / Integrity (admin)" reload={result.refresh}>{result.phase==='loading'?<Loading/>:result.phase==='error'?<OfflineState compact error={result.error} retry={result.refresh}/>:<>
      <p>Observed: {display(result.data.generatedAt)}</p><h3>Integrity</h3><Fields items={[
        ['Quarantined',display(result.data.integrity.quarantined)],['Orphaned',display(result.data.integrity.orphaned)],['Open deletion intents',display(result.data.integrity.deletionIntents)],['Last watchdog scan',display(result.data.integrity.lastScanAt)],
      ]}/><Counts items={result.data.integrity.states}/><h3>Storage states</h3><Counts items={result.data.storageStates}/>
      <h3>Staging</h3><Fields items={[
        ['Enabled',yesNo(result.data.staging.enabled)],['Quota',bytes(result.data.staging.quota)],['Used',bytes(result.data.staging.used)],['Reserved',bytes(result.data.staging.reserved)],['Retained inputs',display(result.data.staging.retainedInputs)],['Retained bytes',bytes(result.data.staging.retainedBytes)],
      ]}/><h3>Artifacts</h3><Fields items={[
        ['Total',bytes(result.data.artifacts.total)],['Volume capacity',bytes(result.data.artifacts.filesystem?.total??null)],['Volume free',bytes(result.data.artifacts.filesystem?.free??null)],
      ]}/>{result.data.artifacts.profiles.map((p,i)=><p key={i}>{display(p.profile)} · {display(p.count)} items · {bytes(p.bytes)}</p>)}
      <Notice>僅呈現後端快照，不能用數量推定某張圖片已完成安全檢查或允許刪除。</Notice>
    </>}</Section>
    <Section title="Workers / leases (admin)" reload={workers.refresh}>{workers.phase==='loading'?<Loading/>:workers.phase==='error'?<OfflineState compact error={workers.error} retry={workers.refresh}/>:<>
      <p>未歸屬的 Lease owner 筆數：{display(workers.data.unattributed)}（不是 active step 總數）</p>{!workers.data.workers.length&&<p>沒有 Worker 紀錄。</p>}
      <WorkerTree workers={workers.data.workers} />
      <p className="muted small">Stopped 的 worker 仍可能正在 drain；PostgreSQL、NATS 和 schema 檢查是已回報的心跳資料。</p>
    </>}</Section>
  </>;
}
type Action = Readonly<{kind:'settings';enabled:boolean;revision:number}> | Readonly<{kind:'proposal';item:Proposal;action:'approve'|'reject'}> | Readonly<{kind:'incident';item:Incident}>;
function actionText(a:Action):string {
  if(a.kind==='settings')return a.enabled?'啟用自動追加回寫；不會恢復已失效的舊工作。':'停用自動追加回寫；使舊的未送出工作失效，不能召回在途請求。';
  if(a.kind==='proposal')return `${a.action==='approve'?'核准':'拒絕'} ${a.item.op??'—'} ${a.item.tag??'—'} (#${a.item.postId})。${a.action==='reject'?'拒絕新增提案會留下永久 suppression。':'核准不等於標籤已寫入 Booru。'}`;
  return `解除事故 #${a.item.postId} 的凍結。必須已人工檢查／修復，系統不會自動補回遺失的標籤。`;
}
function WritebackSummary({data}:{data:WritebackStatus}) {
  return <><Fields items={[
    ['全域設定',data.enabled?'啟用':'停用'],['設定 Revision',data.revision],['實際安全狀態',display(data.effective)],['Blocked reason',display(data.blockedReason)],['Guard version / verified',`${display(data.guard?.version)} / ${yesNo(data.guard?.verified)}`],['Policy version',display(data.policyVersion)],['允許送出',yesNo(data.sendingAllowed)],['要求已驗證 CAS',yesNo(data.requiresVerifiedCAS)],['Mode',display(data.mode)],['Production',yesNo(data.production)],['Updated',display(data.updatedAt)],['Open incidents',display(data.openIncidents)],['Suppressions',display(data.suppressions)],['Applied origins',display(data.appliedOrigins)],
  ]}/><h3>Requests</h3><Counts items={data.requests}/><h3>Proposals</h3><Counts items={data.proposals}/></>;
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
    <Section title="Writeback proposals" reload={reload}><label>State<select value={state} disabled={busy} onChange={e=>{const v=e.target.value;setState(proposalStates.find(s=>s===v)??'all');setAfter(null);setAction(null);}}><option value="all">全部</option>{proposalStates.map(s=><option key={s}>{s}</option>)}</select></label>
      {proposals.phase==='loading'?<Loading/>:proposals.phase==='error'?<OfflineState compact error={proposals.error} retry={reload}/>:<>
        {!proposals.data.items.length&&<p>此頁沒有提案。</p>}{proposals.data.items.map(p=><details key={p.id}><summary>{display(p.op)} {display(p.tag)} · {p.state} · #{p.postId}</summary><p>{display(p.domain)} · {display(p.policy)} · Asset r{p.revision} / g{p.generation}</p><Link href={`/asset/${p.assetId}?revision=${p.revision}`}>查看 Asset（依 Client 授權）</Link><Fields items={[
          ['Proposal',p.id],['Snapshot',display(p.snapshotId)],['Expected change',display(p.expectedChange)],['Expected tags',p.expectedTags.join(' ')||'—'],['Attempt',display(p.attempt)],['Error',display(p.error)],['Updated',display(p.updatedAt)],
        ]}/>{p.state==='proposed'&&<div className="button-row"><button type="button" className="button" disabled={!writable||busy} onClick={()=>choose({kind:'proposal',item:p,action:'approve'})}>核准</button><button type="button" className="button" disabled={!writable||busy} onClick={()=>choose({kind:'proposal',item:p,action:'reject'})}>拒絕</button></div>}</details>)}
        <div className="button-row"><button type="button" className="button" disabled={!after||busy} onClick={()=>{setAfter(null);setAction(null);}}>第一頁</button><button type="button" className="button" disabled={!proposals.data.nextAfter||busy} onClick={()=>{setAfter(proposalPage?.nextAfter??null);setAction(null);}}>下一頁</button></div>
      </>}
    </Section>
    <Section title="Writeback incidents" reload={reload}><label>事故篩選<select disabled={busy} value={open?'open':'all'} onChange={e=>{setOpen(e.target.value==='open');setAction(null);}}><option value="open">未解決</option><option value="all">全部（含已解決）</option></select></label>
      {incidents.phase==='loading'?<Loading/>:incidents.phase==='error'?<OfflineState compact error={incidents.error} retry={reload}/>:<>{!incidents.data.length&&<p>沒有回報此類事故。</p>}{incidents.data.map(i=><details key={i.id}><summary>#{i.postId} · {display(i.kind)} · {i.state}</summary><p>{i.tags.join(' ')||'—'} · {display(i.createdAt)}</p>{i.instance&&<Link href={`/posts/${encodeURIComponent(i.instance)}/${i.postId}`}>查看 Post（依 Client 授權）</Link>}{i.state==='open'&&<p><button className="button" type="button" disabled={!writable||busy} onClick={()=>choose({kind:'incident',item:i})}>人工處理後解除凍結</button></p>}</details>)}<p className="muted small">最多 100 筆；未列出的事故不代表不存在。</p></>}
    </Section>
    {action&&<section className="panel panel-body" aria-label="確認管理操作"><h2>確認操作</h2><p>{actionText(action)}</p>{action.kind!=='settings'&&<label>備註{action.kind==='incident'?'（必填）':''}<input value={note} disabled={busy} maxLength={512} onChange={e=>{setNote(e.target.value);setConfirmed(false);}}/></label>}
      <label className="checkbox-label"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>我已核對此目標及影響，確認提交。</label><div className="button-row"><button type="button" className="button primary" disabled={!confirmed||busy||!writable||(action.kind==='incident'&&!note.trim())} onClick={()=>void submit()}>提交一次</button><button type="button" className="button" disabled={busy} onClick={()=>setAction(null)}>取消</button></div></section>}
    {message&&<p role="status">{message}</p>}
  </>;
}
