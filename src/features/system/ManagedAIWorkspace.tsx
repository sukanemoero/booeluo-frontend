import type { CapabilityCatalog,CapabilityEvidence } from '../../core/capabilities.ts';
import { useCallback,useState } from 'react';
import { aiKinds,type AIKind,type AIObject } from '../../core/managed-ai.ts';
import { useRequest } from '../../shared/use-request.ts';
import { Notice } from '../../shared/ui/common.tsx';
import { AISection,AIWriteReason } from './managed-ai-ui.tsx';
import { CompactToolbar, WrappingTabs } from '../../shared/ui/Information.tsx';
import { ResourcePanel } from './ManagedAIResources.tsx';
import { BindingsPanel,ConfigurationsPanel } from './ManagedAIConfiguration.tsx';
import { TestingCenter } from './ManagedAITesting.tsx';
import { OverviewPanel, RuntimePanel, UsageBudgetPanel } from './ManagedAIObservations.tsx';
import type { OperationsAPI } from './operations.ts';
import type { ManagedAIAPI } from './managed-ai.ts';
const tabs=['Overview','Connections','Models','Profiles','Strategies','Defaults & Bindings','Configurations','Testing Center','Runtime','Usage & Budget'] as const;
type Tab=typeof tabs[number];
const offlineActions:Record<Tab,readonly string[]>={
 Overview:['重新讀取 AI 狀態'],Connections:['建立','編輯','設定憑證','撤銷','Validate','Probe','Discover Models','刪除'],
 Models:['建立','編輯','Validate','Probe','Inference','刪除'],Profiles:['建立','編輯','Validate','Probe','Inference','刪除'],
 Strategies:['建立','編輯','Validate','Probe','Inference','刪除'],'Defaults & Bindings':['編輯 Defaults','編輯 Candidates','Resolve Preview'],
 Configurations:['Validate','Activate','Rollback'],'Testing Center':['Validate','Probe','Inference','取消測試'],Runtime:['重新讀取 Runtime'],'Usage & Budget':['重新讀取 Budget Accounts']
};
const tabLabels:Record<Tab,string>={
 Overview:'概覽',Connections:'連線',Models:'模型',Profiles:'執行設定',Strategies:'策略',
 'Defaults & Bindings':'預設與綁定',Configurations:'配置與發布','Testing Center':'測試中心',Runtime:'執行狀態','Usage & Budget':'使用量與預算'
};
const groups:readonly {label:string;items:readonly Tab[]}[]=[
 {label:'概況',items:['Overview']},
 {label:'資源管理',items:['Connections','Models','Profiles','Strategies']},
 {label:'配置與驗證',items:['Defaults & Bindings','Configurations','Testing Center']},
 {label:'執行與費用',items:['Runtime','Usage & Budget']},
];
function Online({api,operations,tab,setTab,seed,setSeed,catalog}:{api:ManagedAIAPI;operations:OperationsAPI|null;tab:Tab;setTab:(v:Tab)=>void;seed:AIObject|null;setSeed:(v:AIObject|null)=>void;catalog:CapabilityCatalog|null}){
 const access=useRequest(useCallback(signal=>api.canWrite({signal}),[api]));
 const evidence:CapabilityEvidence=access.phase==='success'?access.data?{state:'ready',reason:'service_observed'}:{state:'blocked',reason:'permission_denied'}:{state:'unavailable',reason:'dependency_not_observed'};
 const enabled=catalog?.resolve({mode:'live',evidence:{'managed-ai-write':evidence}})['system.ai-management.write']?.canInvoke===true;
 const kind=tab.toLowerCase() as AIKind;
 return <>
 <CompactToolbar label="管理權限"><span>{enabled?'本機 Gateway 已允許管理寫入（後端權限及政策仍適用）':'本機唯讀 / 管理權限未確認'}</span><button type="button" className="button" onClick={access.refresh}>重新確認管理權限</button></CompactToolbar>
 <AIWriteReason enabled={enabled}/>
 {tab==='Overview'?<OverviewPanel api={api} onNavigate={setTab}/>:aiKinds.includes(kind)?<ResourcePanel key={kind} api={api} kind={kind} enabled={enabled} seed={kind==='models'?seed:null} onSeedUsed={()=>setSeed(null)}/>:tab==='Defaults & Bindings'?<BindingsPanel api={api} enabled={enabled}/>:tab==='Configurations'?<ConfigurationsPanel api={api} enabled={enabled}/>:tab==='Testing Center'?<TestingCenter api={api} enabled={enabled} onDiscover={value=>{setSeed(value);setTab('Models');}}/>:tab==='Runtime'?<RuntimePanel api={api} operations={operations}/>:<UsageBudgetPanel api={api} operations={operations}/>}

 </>;
}
export function ManagedAIWorkspace({api,operations,catalog}:{api:ManagedAIAPI|null;operations:OperationsAPI|null;catalog:CapabilityCatalog|null}){
 const [tab,setTab]=useState<Tab>('Overview'),[seed,setSeed]=useState<AIObject|null>(null);
 return <div className="managed-ai operations-workspace"><nav className="managed-ai-nav" aria-label="AI 管理工作區">{groups.map(group=><div key={group.label} className="managed-ai-nav-group"><p>{group.label}</p><WrappingTabs<Tab> label={group.label} items={group.items.map(id=>({id,label:tabLabels[id]}))} selected={tab} onSelect={next=>{if(next!==tab){setSeed(null);setTab(next);}}}/></div>)}</nav>
 {!api?<AISection title={tabLabels[tab]}><Notice>Offline Mode：不建立 AI Management Transport，不呼叫後端或 Provider，不模擬成功。</Notice><div className="button-row">{offlineActions[tab].map(a=><button type="button" className="button" disabled key={a}>{a}</button>)}</div><AIWriteReason enabled={false}/></AISection>:<Online api={api} operations={operations} tab={tab} setTab={setTab} seed={seed} setSeed={setSeed} catalog={catalog}/>}
 </div>;
}
