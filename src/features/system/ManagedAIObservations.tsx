import { useCallback, useState, type ReactNode } from 'react';
import { aiItems, type AIObject } from '../../core/managed-ai.ts';
import { Badge, Notice } from '../../shared/ui/common.tsx';
import { ResourceRow, SummaryStrip } from '../../shared/ui/Information.tsx';
import { AICopy, AIFields, AIProperties, AIRead, AISection, useAIRequest } from './managed-ai-ui.tsx';
import { activeVM, budgetVM, configurationChanges, configurationVM, display, observedCount, readinessVM, roleVM, yesNo, type RoleVM } from './managed-ai-view-model.ts';
import type { ManagedAIAPI } from './managed-ai.ts';
import type { OperationsAPI } from './operations.ts';
import { usageWindows, type Usage, type UsageWindow } from './operations-model.ts';

type OverviewTarget = 'Configurations' | 'Runtime' | 'Testing Center' | 'Usage & Budget';
function ReadyStatus({configured,ready,enabled}:{configured:boolean|null;ready:boolean|null;enabled:boolean|null}){
 if(enabled===false)return <Badge tone="disabled">AI 已停用</Badge>;
 if(configured===false)return <Badge>未配置</Badge>;
 if(configured===true&&ready===true)return <Badge tone="good">回報就緒</Badge>;
 if(configured===true&&ready===false)return <Badge tone="warning">未就緒</Badge>;
 return <Badge tone="unknown">狀態未確認</Badge>;
}
export function ReleaseSummary({data}:{data:AIObject}){
 const active=activeVM(data), revision=active.configuration?.revision;
 return <>
 <SummaryStrip compact label="配置與執行狀態" items={[
  {id:'active',label:'Active Release',value:revision===0?'尚未發布':revision==null?'未確認':'r'+revision},
  {id:'draft',label:'Draft Revision',value:active.draftRevision===0?'尚未建立':active.draftRevision==null?'未確認':'r'+active.draftRevision},
  {id:'runtime',label:'Runtime Verified',value:yesNo(active.runtimeVerified),detail:'非 Provider 推論驗證'},
  {id:'roles',label:'回報角色 Instance',value:display(active.observations?.length),detail:'本次回報，不代表全部部署角色'},
 ]}/>
 {active.configuration&&revision!==0&&<p className="muted">已發布配置包含 {active.configuration.profiles.length} 個 Profile、{active.configuration.strategies.length} 個 Strategy、{active.configuration.bindings.length} 個 Binding。</p>}
 </>;
}
function ReadinessSummary({data,full=false}:{data:AIObject;full?:boolean}){
 const vm=readinessVM(data), caps=vm.capabilities;
 return <>
 <SummaryStrip compact label="AI 能力概況" items={[
  {id:'enabled',label:'AI 啟用',value:yesNo(vm.enabled)},
  {id:'ready',label:'回報就緒',value:vm.enabled===false?'已停用':caps.filter(c=>c.configured===true&&c.ready===true).length},
  {id:'blocked',label:'已配置未就緒',value:caps.filter(c=>c.configured===true&&c.ready===false).length},
  {id:'none',label:'未配置',value:caps.filter(c=>c.configured===false).length},
  {id:'unknown',label:'狀態未確認',value:caps.filter(c=>c.configured===null||c.configured===true&&c.ready===null).length},
 ]}/>
 <p className="muted">本次回報 {caps.length} 筆能力 · {display(vm.generatedAt)}。預設上傳方案：{display(vm.defaultPlan)}。</p>
 {!caps.length&&<p>沒有回報能力資料。</p>}
 <ul className="managed-ai-rows">{caps.filter(c=>full||vm.enabled!==false&&(c.configured!==true||c.ready!==true)).map((c,i)=><li key={String(c.capability)+':'+i}>
  <ResourceRow primary={display(c.capability)} secondary={c.reason||c.code||c.model||undefined} status={<ReadyStatus configured={c.configured} ready={c.ready} enabled={vm.enabled}/>}/>
  {full&&<details><summary>能力與來源</summary><AIProperties items={[
   ['Physical Profile',<AICopy label="Physical Profile" value={c.profile}/>],['模型',display(c.model)],['連線',display(c.connection)],['阻擋代碼',display(c.code)],['阻擋原因',display(c.reason)]
  ]}/></details>}
 </li>)}</ul>
 </>;
}
export function OverviewPanel({api,onNavigate}:{api:ManagedAIAPI;onNavigate:(tab:OverviewTarget)=>void}){
 const active=useAIRequest(useCallback(signal=>api.read('active',undefined,{signal}),[api]));
 const draft=useAIRequest(useCallback(signal=>api.read('bindings',undefined,{signal}),[api]));
 const ready=useAIRequest(useCallback(signal=>api.read('readiness',undefined,{signal}),[api]));
 return <>
 <AISection title="配置概況" refresh={()=>{active.refresh();draft.refresh();}}>
  <AIRead state={active}>{data=><><ReleaseSummary data={data}/>
   <AIRead state={draft}>{raw=>{
    const observed=activeVM(data),a=observed.configuration,d=configurationVM(raw);
    if(!a||!d||observed.draftRevision!==d.revision)return <p>無法確認精確配置差異，請重新讀取 Active 與 Draft。</p>;
    const changes=configurationChanges(a,d);
    return <p>{changes.length?('候選配置有 '+changes.length+' 項 Profile／Strategy／Binding 差異。'):'候選與已發布內容未見差異。'}{a.revision===0?' 目前沒有已發布 Release。':''}</p>;
   }}</AIRead>
   <div className="button-row"><button type="button" className="button" onClick={()=>onNavigate('Configurations')}>檢視配置與發布</button><button type="button" className="button" onClick={()=>onNavigate('Runtime')}>檢視執行角色</button></div>
  </>}</AIRead>
 </AISection>
 <AISection title="能力與待處理事項" refresh={ready.refresh}>
  <AIRead state={ready}>{data=><ReadinessSummary data={data}/>}</AIRead>
  <Notice>發布與回報就緒不等於推論成功。實際推論測試需要明確授權，且可能產生費用。</Notice>
  <div className="button-row"><button type="button" className="button" onClick={()=>onNavigate('Testing Center')}>前往測試中心</button><button type="button" className="button" onClick={()=>onNavigate('Usage & Budget')}>檢視使用量與預算</button></div>
 </AISection>
 </>;
}
function RoleRows({roles,activeRevision,showClients=false}:{roles:RoleVM[]|null;activeRevision:number|null;showClients?:boolean}){
 if(!roles?.length)return <p>{roles===null?'未取得角色觀測。':'沒有回報角色 Instance。'}</p>;
 return <ul className="managed-ai-rows">{roles.map((r,i)=><li key={String(r.role)+':'+String(r.instance)+':'+i}>
  <ResourceRow primary={display(r.role)} secondary={'觀測 Revision '+display(r.revision)+' · '+display(r.seenAt)+(showClients&&r.clients?' · Entries '+display(r.clients.entries)+' · 使用中 '+display(r.clients.inUse)+' · 等待 '+display(r.clients.waiters):'')} status={r.revision===null||activeRevision===null?<Badge tone="unknown">未確認</Badge>:activeRevision===0?<Badge>未發布</Badge>:r.revision===activeRevision?<Badge tone="good">版本相符</Badge>:<Badge tone="warning">版本不符</Badge>}/>
  <details><summary>{showClients?'Instance / Client Pool 明細':'Instance 明細'}</summary><AIProperties items={[
   ['Instance',<AICopy label="Instance ID" value={r.instance}/>],
   ...(showClients&&r.clients?[
    ['Client entries',display(r.clients.entries)],['使用中 / 閒置',display(r.clients.inUse)+' / '+display(r.clients.idle)],['初始化 / 關閉中',display(r.clients.initializing)+' / '+display(r.clients.closing)],['等待 / 最大等待',display(r.clients.waiters)+' / '+display(r.clients.maxWaiters)],['最大 entries',display(r.clients.maxEntries)]
   ] as const:[])
  ]}/></details>
 </li>)}</ul>;
}
function LazyDetails({title,children}:{title:string;children:()=>ReactNode}){
 const [open,setOpen]=useState(false);
 return <details className="managed-ai-subsection" onToggle={e=>setOpen(e.currentTarget.open)}><summary>{title}</summary>{open&&children()}</details>;
}
function DeploymentSummary({api}:{api:OperationsAPI}){
 const state=useAIRequest(useCallback(signal=>api.readAI({signal}),[api]));
 return <><button type="button" className="button" onClick={state.refresh}>重新讀取方案與搜尋預設</button>
 <AIRead state={state}>{data=><>
 <p>觀測時間：{display(data.generatedAt)}</p>
 <h3>可執行方案</h3><ul className="managed-ai-rows">{data.plans.plans.map(p=><li key={p.version}><ResourceRow primary={p.version} secondary={p.reason} status={<Badge tone={p.available?'good':'disabled'}>{p.available?'可選':'不可選'}</Badge>}/></li>)}</ul>
 <h3>搜尋預設</h3>{data.search?<AIProperties items={[
  ['Text query',yesNo(data.search.textQuery)],['Space',display(data.search.space)],['Query Profile',display(data.search.profile)],['Rerank Profile',display(data.search.rerank)]
 ]}/>:<p>未回報搜尋預設。</p>}
 </>}</AIRead></>;
}
export function RuntimePanel({api,operations}:{api:ManagedAIAPI;operations:OperationsAPI|null}){
 const runtime=useAIRequest(useCallback(signal=>api.read('runtime',undefined,{signal}),[api]));
 const readiness=useAIRequest(useCallback(signal=>api.read('readiness',undefined,{signal}),[api]));
 const clients=useAIRequest(useCallback(signal=>api.read('clients',undefined,{signal}),[api]));
 return <>
 <Notice>角色觀測、Release 版本相符與 Capability Ready 皆不是 Provider 推論驗證；不推測未回報的 Client 狀態或心跳健康。</Notice>
 <AISection title="執行角色與 Release" refresh={runtime.refresh}><AIRead state={runtime}>{data=>{
  const vm=activeVM(data);
  return <><ReleaseSummary data={data}/><RoleRows roles={vm.observations} activeRevision={vm.configuration?.revision??null}/><AIFields data={data}/></>;
 }}</AIRead></AISection>
 <AISection title="Capability Readiness" refresh={readiness.refresh}>
  <AIRead state={readiness}>{data=><><ReadinessSummary data={data} full/><AIFields data={data}/></>}</AIRead>
  {operations&&<LazyDetails title="上傳方案與搜尋預設">{()=> <DeploymentSummary api={operations}/>}</LazyDetails>}
 </AISection>
 <AISection title="Client Pool" refresh={clients.refresh}><AIRead state={clients}>{data=><>
  <p>Active Revision：{display(observedCount(data.active_revision))}</p>
  <RoleRows roles={Array.isArray(data.items)?aiItems(data.items).map(roleVM):null} activeRevision={observedCount(data.active_revision)} showClients/>
  <AIFields data={data}/>
 </>}</AIRead></AISection>
 </>;
}
const amount=(v:string|null)=>v===null?'未確認':v+' USD';
function BudgetAccount({raw}:{raw:AIObject}){
 const b=budgetVM(raw);
 return <div className="managed-ai-budget">
 <ResourceRow primary={display(b.account)} secondary={b.reason??undefined} status={<Badge tone={b.available===true?'good':b.available===false?'warning':'unknown'}>{b.available===true?'可接受新預留':b.available===false?'阻擋新預留':'未確認'}</Badge>}/>
 <SummaryStrip compact label="預算金額（後端 Decimal USD）" items={[
  {id:'cap',label:'上限',value:amount(b.cap)},
  {id:'settled',label:'已結算',value:amount(b.settled)},
  {id:'reserved',label:'已預留',value:amount(b.reserved)},
  {id:'unresolved',label:'未決金額',value:amount(b.unresolved)},
  {id:'remaining',label:'剩餘',value:amount(b.remaining)}
 ]}/>
 <AIProperties items={[
  ['已付費嘗試 / 上限',display(b.attempts)+' / '+display(b.maxAttempts)],
  ['開放預留',display(b.open)],['未知結果預留',display(b.unknown)],['阻擋原因',b.reason??(b.available===true?'無回報阻擋原因':'未確認')]
 ]}/>
 <AIFields data={raw}/>
 </div>;
}
function NativeBudget({api}:{api:ManagedAIAPI}){
 const [cursor,setCursor]=useState<string|number|undefined>();
 const state=useAIRequest(useCallback(signal=>api.read('usage',cursor,{signal}),[api,cursor]));
 return <AISection title="原生預算帳戶" refresh={state.refresh}>
 <AIRead state={state}>{data=><>
  {aiItems(data.items).length?<ul className="managed-ai-rows">{aiItems(data.items).map((row,i)=><li key={String(row.account)+':'+i}><BudgetAccount raw={row}/></li>)}</ul>:<p>此頁沒有回報預算帳戶。</p>}
  <div className="button-row"><button className="button" type="button" disabled={cursor===undefined} onClick={()=>setCursor(undefined)}>第一頁</button><button className="button" type="button" disabled={typeof data.next_after!=='string'||!data.next_after} onClick={()=>{if(typeof data.next_after==='string'&&data.next_after)setCursor(data.next_after);}}>下一頁</button></div>
 </>}</AIRead>
 <p className="muted">金額保留後端精確 Decimal 字串，不換算或推測比例；未知與未決成本不是免費。部署預算政策、Master Key 及 Endpoint Allowlist 由 operator 管理，不提供編輯或重設 ledger。</p>
 </AISection>;
}
function UsageSummary({data}:{data:Usage}){
 return <SummaryStrip compact label="請求與費用" items={[
  {id:'requests',label:'請求',value:display(data.requests),detail:'成功 / 失敗 '+display(data.succeeded)+' / '+display(data.failed)},
  {id:'actual',label:'實際回報 USD',value:display(data.actual)},
  {id:'estimated',label:'估計 USD',value:display(data.estimated)},
  {id:'unknown',label:'成本未知請求',value:display(data.unknownCost)},
  {id:'free',label:'免費模型請求',value:display(data.free)},
 ]}/>;
}
function UsageStats({api,window}:{api:OperationsAPI;window:UsageWindow}){
 const state=useAIRequest(useCallback(signal=>api.readUsage(window,{signal}),[api,window]));
 return <>
 <button type="button" className="button" onClick={state.refresh}>重新讀取統計</button>
 <AIRead state={state}>{data=><>
 <p>{data.window} · {display(data.generatedAt)} · Provider 啟用：{yesNo(data.enabled)}</p>
 <UsageSummary data={data.totals}/>
 <p className="muted">結果未知 / 未送出：{display(data.totals.unknown)} / {display(data.totals.notSent)}。不把實際與估計相加當成結算。</p>
 {data.profiles.length?<div className="managed-ai-table-scroll" role="region" aria-label="依 Profile 與模型統計（可水平捲動）" tabIndex={0}>
 <table className="managed-ai-table"><thead><tr><th scope="col">模型 / Profile</th><th scope="col">能力</th><th scope="col">請求</th><th scope="col">實際 USD</th><th scope="col">估計 USD</th><th scope="col">成本未知 / 免費</th></tr></thead><tbody>
 {data.profiles.map(p=><tr key={p.id}><th scope="row"><strong>{display(p.model)}</strong><details><summary>Profile / 版本與請求明細</summary><AICopy label="Profile ID" value={p.id}/><AIProperties items={[
  ['版本',display(p.version)],['成功 / 失敗',display(p.usage.succeeded)+' / '+display(p.usage.failed)],['未知 / 未送出',display(p.usage.unknown)+' / '+display(p.usage.notSent)]
 ]}/></details></th><td>{display(p.capability)}</td><td className="managed-ai-number">{display(p.usage.requests)}</td><td className="managed-ai-number">{display(p.usage.actual)}</td><td className="managed-ai-number">{display(p.usage.estimated)}</td><td>{display(p.usage.unknownCost)} / {display(p.usage.free)}</td></tr>)}
 </tbody></table></div>:<p>期間內沒有回報 Profile 統計。</p>}
 {data.unprofiled&&<details><summary>未歸屬 Profile 的請求</summary><UsageSummary data={data.unprofiled}/><p>未知 / 未送出：{display(data.unprofiled.unknown)} / {display(data.unprofiled.notSent)}</p></details>}
 </>}</AIRead>
 </>;
}
function VectorSpaces({api}:{api:OperationsAPI}){
 const state=useAIRequest(useCallback(signal=>api.readSpaces({signal}),[api]));
 return <><button type="button" className="button" onClick={state.refresh}>重新讀取向量空間</button>
 <AIRead state={state}>{data=><>
 <p>註冊空間與 Profile 成員並非目前可推論或每張圖片已有有效向量的證明。</p>
 {data.spaces.length?<ul className="managed-ai-rows">{data.spaces.map((s,i)=><li key={String(s.id)+':'+i}><ResourceRow primary={display(s.id)} secondary={display(s.dimension)+' 維 · '+display(s.metric)+' · '+s.members.length+' 個成員'}/><details><summary>成員與輸入範圍</summary><AIProperties items={s.members.map(m=>[display(m.profile),display(m.role)+' · '+(m.scopes.join(', ')||'未確認')] as const)}/></details></li>)}</ul>:<p>沒有回報註冊空間。</p>}
 <p>Rerank Profiles：{data.rerankProfiles.join(', ')||'無回報'}</p>
 </>}</AIRead></>;
}
export function UsageBudgetPanel({api,operations}:{api:ManagedAIAPI;operations:OperationsAPI|null}){
 const [window,setWindow]=useState<UsageWindow>('24h');
 return <>
 <NativeBudget api={api}/>
 <AISection title="Provider 使用量">
  {operations?<><label>統計期間<select value={window} onChange={e=>{const selected=usageWindows.find(w=>w===e.target.value);if(selected)setWindow(selected);}}>{usageWindows.map(w=><option key={w} value={w}>{w}</option>)}</select></label>
  <UsageStats key={window} api={operations} window={window}/>
  <LazyDetails title="已註冊向量空間與 Profile 來源">{()=> <VectorSpaces api={operations}/>}</LazyDetails></>:<Notice>未配置 Operations API，使用量與向量空間查閱停用。</Notice>}
 </AISection>
 </>;
}
