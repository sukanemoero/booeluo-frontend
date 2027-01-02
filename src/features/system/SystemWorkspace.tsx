import type { CapabilityCatalog } from '../../core/capabilities.ts';
import { ManagedAIWorkspace } from './ManagedAIWorkspace.tsx';
import type { ManagedAIAPI } from './managed-ai.ts';
import './managed-ai.css';
import { LifecyclePanel } from './LifecyclePanel.tsx';
import { WritebackExecution } from './WritebackExecution.tsx';
import type { OperationsMaintenanceAPI } from './maintenance.ts';
import { useState, type ReactNode } from 'react';
import { Link } from '../../shared/navigation.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import { t } from '../../shared/text.ts';
import { Notice, PageHeader } from '../../shared/ui/common.tsx';
import { WrappingTabs } from '../../shared/ui/Information.tsx';
import { SystemPage } from './pages.tsx';
import { ProvidersPanel, StoragePanel, WorkersPanel, WritebackPanel } from './OperationsPanel.tsx';
import { MessagingPanel } from './MessagingPanel.tsx';
import { PingMonitor, ResourcesPanel } from './MonitorPanels.tsx';
import '../../shared/ui/operations-workspace.css';
import './monitor.css';
import type { OperationsAPI } from './operations.ts';
import type { StatusController } from './status.ts';

const monitorTabs=[{id:'ping',label:'Ping Monitor'},{id:'core-registry',label:'Core Registry'},{id:'workers',label:'Workers'},{id:'queue',label:'Queue / Messaging'},{id:'providers',label:'AI'},{id:'storage',label:'Storage'},{id:'resources',label:'Resources'},{id:'diagnostics',label:'Diagnostics'}] as const;
const managementTabs=[{id:'ai-management',label:'AI Configuration'},{id:'lifecycle',label:'Lifecycle'},{id:'writeback',label:'Writeback'}] as const;
const sections=[{id:'monitor',label:'系統監控'},{id:'management',label:'系統管理'}] as const;
export function SystemWorkspace({status,operations,maintenance=null,managedAI=null,capabilityCatalog=null,coreRegistryPanel=null}:{status:StatusController;operations:OperationsAPI|null;maintenance?:OperationsMaintenanceAPI|null;managedAI?:ManagedAIAPI|null;capabilityCatalog?:CapabilityCatalog|null;coreRegistryPanel?:ReactNode}) {
  const [section,setSection]=useState<typeof sections[number]['id']>('monitor');
  const [tab,setTab]=useState<typeof monitorTabs[number]['id']>('ping');
  const [manage,setManage]=useState<typeof managementTabs[number]['id']>('ai-management');
  const visibleMonitorTabs = coreRegistryPanel ? monitorTabs : monitorTabs.filter(t => t.id !== 'core-registry');
  return <div className="operations-workspace system-workspace">
    <PageHeader eyebrow="SYSTEM" title={t.system} description="伺服器健康、資源及管理工作區。" action={!coreRegistryPanel ? <Link href="/system/connection" className="icon-button system-connection-gear" title="Connection Settings" aria-label="連線設定"><Icon name="gear" /></Link> : undefined} />
    <WrappingTabs label="系統工作區" items={sections} selected={section} onSelect={setSection}/>
    {section==='monitor'?<>
      <WrappingTabs label="System Monitor" items={visibleMonitorTabs} selected={tab} onSelect={setTab}/>
      {tab==='ping'?<PingMonitor status={status}/>:tab==='diagnostics'?<SystemPage status={status}/>:tab==='core-registry'&&coreRegistryPanel?coreRegistryPanel:<>
        <PageHeader headingLevel={2} eyebrow="SYSTEM / MONITOR" title={monitorTabs.find(t=>t.id===tab)?.label??'System'} description="唯讀監控；依實際後端回報及讀取權限顯示。"/>
        {tab==='queue'?<MessagingPanel status={status}/>:!operations?<Notice>離線模式：不呼叫管理 API，也不模擬監控結果。</Notice>:tab==='workers'?<WorkersPanel api={operations}/>:tab==='providers'?<ProvidersPanel api={operations}/>:tab==='storage'?<StoragePanel api={operations}/>:<ResourcesPanel api={operations}/>}
      </>}
    </>:<>
      <WrappingTabs label="System management" items={managementTabs} selected={manage} onSelect={setManage}/>
      <PageHeader headingLevel={2} eyebrow="SYSTEM / MANAGEMENT" title={managementTabs.find(t=>t.id===manage)?.label??'System management'} description="明確管理操作；原有權限、確認及後端安全政策仍然有效。"/>
      {manage==='ai-management'?<ManagedAIWorkspace api={managedAI} operations={operations} catalog={capabilityCatalog}/>:!operations?<Notice>離線模式：管理操作未開放。</Notice>:manage==='lifecycle'?(maintenance?<LifecyclePanel api={maintenance} operations={operations}/>:<Notice>Lifecycle 管理能力未提供。</Notice>):<><WritebackPanel api={operations}/>{maintenance&&<WritebackExecution api={maintenance} operations={operations}/>}</>}
    </>}
  </div>;
}
