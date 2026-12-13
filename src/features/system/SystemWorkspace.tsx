import type { CapabilityCatalog } from '../../core/capabilities.ts';
import { ManagedAIWorkspace } from './ManagedAIWorkspace.tsx';
import type { ManagedAIAPI } from './managed-ai.ts';
import './managed-ai.css';
import { LifecyclePanel } from './LifecyclePanel.tsx';
import { WritebackExecution } from './WritebackExecution.tsx';
import type { OperationsMaintenanceAPI } from './maintenance.ts';
import { useState } from 'react';
import { Notice, PageHeader } from '../../shared/ui/common.tsx';
import { SystemPage } from './pages.tsx';
import { ProvidersPanel, StoragePanel, WorkersPanel, WritebackPanel } from './OperationsPanel.tsx';
import { MessagingPanel } from './MessagingPanel.tsx';
import '../../shared/ui/operations-workspace.css';
import type { OperationsAPI } from './operations.ts';
import type { StatusController } from './status.ts';

const tabs=[{id:'overview',label:'系統概況'},{id:'providers',label:'AI / Providers'},{id:'ai-management',label:'AI Configuration'},{id:'workers',label:'Workers / Messaging'},{id:'storage',label:'Storage / Integrity'},{id:'writeback',label:'Writeback'}] as const;
export function SystemWorkspace({status,operations,maintenance=null,managedAI=null,capabilityCatalog=null}:{status:StatusController;operations:OperationsAPI|null;maintenance?:OperationsMaintenanceAPI|null;managedAI?:ManagedAIAPI|null;capabilityCatalog?:CapabilityCatalog|null}) {
  const [tab,setTab]=useState<typeof tabs[number]['id']>('overview');
  return <div className="operations-workspace">
    <div className="operations-tabs" aria-label="System workspace">{tabs.map(item=><button type="button" key={item.id} aria-pressed={tab===item.id} onClick={()=>setTab(item.id)}>{item.label}</button>)}</div>
    {tab==='overview'?<SystemPage status={status}/>:<>
      <PageHeader eyebrow="SYSTEM / OPERATIONS" title={tabs.find(t=>t.id===tab)?.label??'System'} description="依目前後端能力、權限及觀測資料顯示。"/>
      {tab==='ai-management'?<ManagedAIWorkspace api={managedAI} operations={operations} catalog={capabilityCatalog}/>:!operations?<Notice>離線模式：不呼叫管理 API，也不模擬管理結果。</Notice>:tab==='providers'?<ProvidersPanel api={operations}/>:tab==='workers'?<><WorkersPanel api={operations}/><MessagingPanel status={status}/></>:tab==='storage'?<><StoragePanel api={operations}/>{maintenance&&<LifecyclePanel api={maintenance} operations={operations}/>}</>:<><WritebackPanel api={operations}/>{maintenance&&<WritebackExecution api={maintenance} operations={operations}/>}</>}
    </>}
  </div>;
}
