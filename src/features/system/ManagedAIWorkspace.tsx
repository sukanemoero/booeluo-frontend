import type { CapabilityCatalog,CapabilityEvidence } from '../../core/capabilities.ts';
import { useCallback,useState } from 'react';
import { aiKinds,type AIKind,type AIObject } from '../../core/managed-ai.ts';
import { useRequest } from '../../shared/use-request.ts';
import { Notice } from '../../shared/ui/common.tsx';
import { AIPage,AIRead,AISection,AIWriteReason } from './managed-ai-ui.tsx';
import { ResourcePanel } from './ManagedAIResources.tsx';
import { BindingsPanel,ConfigurationsPanel } from './ManagedAIConfiguration.tsx';
import { TestingCenter } from './ManagedAITesting.tsx';
import { ProvidersPanel } from './OperationsPanel.tsx';
import type { OperationsAPI } from './operations.ts';
import type { AIView,ManagedAIAPI } from './managed-ai.ts';
const tabs=['Overview','Connections','Models','Profiles','Strategies','Defaults & Bindings','Configurations','Testing Center','Runtime','Usage & Budget'] as const;
type Tab=typeof tabs[number];
const offlineActions:Record<Tab,readonly string[]>={
 Overview:['重新讀取 AI 狀態'],Connections:['建立','編輯','設定憑證','撤銷','Validate','Probe','Discover Models','刪除'],
 Models:['建立','編輯','Validate','Probe','Inference','刪除'],Profiles:['建立','編輯','Validate','Probe','Inference','刪除'],
 Strategies:['建立','編輯','Validate','Probe','Inference','刪除'],'Defaults & Bindings':['編輯 Defaults','編輯 Candidates','Resolve Preview'],
 Configurations:['Validate','Activate','Rollback'],'Testing Center':['Validate','Probe','Inference','取消測試'],Runtime:['重新讀取 Runtime'],'Usage & Budget':['重新讀取 Budget Accounts']
};
function View({api,view,title}:{api:ManagedAIAPI;view:AIView;title:string}){
 const [cursor,setCursor]=useState<string|number|undefined>();
 const state=useRequest(useCallback(signal=>api.read(view,cursor,{signal}),[api,view,cursor]));
 return <AISection title={title} refresh={state.refresh}><AIRead state={state}>{data=><AIPage data={data} cursor={cursor} setCursor={setCursor}/>}</AIRead></AISection>;
}
function Online({api,operations,tab,setTab,seed,setSeed,catalog}:{api:ManagedAIAPI;operations:OperationsAPI|null;tab:Tab;setTab:(v:Tab)=>void;seed:AIObject|null;setSeed:(v:AIObject|null)=>void;catalog:CapabilityCatalog|null}){
 const access=useRequest(useCallback(signal=>api.canWrite({signal}),[api]));
 const evidence:CapabilityEvidence=access.phase==='success'?access.data?{state:'ready',reason:'service_observed'}:{state:'blocked',reason:'permission_denied'}:{state:'unavailable',reason:'dependency_not_observed'};
 const enabled=catalog?.resolve({mode:'live',evidence:{'managed-ai-write':evidence}})['system.ai-management.write']?.canInvoke===true;
 const kind=tab.toLowerCase() as AIKind;
 return <>
 <div className="operations-toolbar"><span>{enabled?'本機 Gateway 已允許管理寫入（後端權限及政策仍適用）':'本機唯讀 / 管理權限未確認'}</span><button type="button" className="button" onClick={access.refresh}>重新確認管理權限</button></div>
 <AIWriteReason enabled={enabled}/>
 {tab==='Overview'?<>{operations&&<ProvidersPanel api={operations}/>}<View api={api} view="active" title="Managed Configuration / Active Release"/><Notice>Active Release 與 Runtime Verified 不是 Provider Inference 驗證。</Notice></>:aiKinds.includes(kind)?<ResourcePanel key={kind} api={api} kind={kind} enabled={enabled} seed={kind==='models'?seed:null} onSeedUsed={()=>setSeed(null)}/>:tab==='Defaults & Bindings'?<BindingsPanel api={api} enabled={enabled}/>:tab==='Configurations'?<ConfigurationsPanel api={api} enabled={enabled}/>:tab==='Testing Center'?<TestingCenter api={api} enabled={enabled} onDiscover={value=>{setSeed(value);setTab('Models');}}/>:tab==='Runtime'?<><Notice>Runtime Heartbeat 不代表 Provider 推論成功；以下為後端回報的執行角色及 Instance 統計，不推測逐 Client 狀態。</Notice><View api={api} view="readiness" title="Capability Readiness"/><View api={api} view="runtime" title="Runtime Roles / Release"/><View api={api} view="clients" title="Client Pool"/></>:<><View api={api} view="usage" title="Budget Accounts"/><Notice>Estimate、Actual、Unknown 及 Unresolved 不可互相代替。Budget Policy、Master Key、Endpoint Allowlist 屬部署層，沒有寫入 API。</Notice>{operations&&<ProvidersPanel api={operations}/>}</>}
 </>;
}
export function ManagedAIWorkspace({api,operations,catalog}:{api:ManagedAIAPI|null;operations:OperationsAPI|null;catalog:CapabilityCatalog|null}){
 const [tab,setTab]=useState<Tab>('Overview'),[seed,setSeed]=useState<AIObject|null>(null);
 return <div className="managed-ai operations-workspace"><div className="operations-tabs" aria-label="AI Configuration Workspace">{tabs.map(t=><button key={t} type="button" aria-pressed={tab===t} onClick={()=>{setTab(t);setSeed(null);}}>{t}</button>)}</div>
 {!api?<AISection title={tab}><Notice>Offline Mode：不建立 AI Management Transport，不呼叫後端或 Provider，不模擬成功。</Notice><div className="button-row">{offlineActions[tab].map(a=><button type="button" className="button" disabled key={a}>{a}</button>)}</div><AIWriteReason enabled={false}/></AISection>:<Online api={api} operations={operations} tab={tab} setTab={setTab} seed={seed} setSeed={setSeed} catalog={catalog}/>}
 </div>;
}
