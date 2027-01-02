import { useCallback, useState, useSyncExternalStore } from 'react';
import { useRequest } from '../../shared/use-request.ts';
import { Badge, formatBytes, Loading, Notice, OfflineState, PageHeader, StatusIndicator, type StatusTone } from '../../shared/ui/common.tsx';
import { CompactToolbar, PropertyList, ResourceRow, SummaryStrip, TechnicalDetails } from '../../shared/ui/Information.tsx';
import { probePaths, type ServiceHealth, type ProbePath } from './contract.ts';
import { healthHistoryLimit, type StatusController } from './status.ts';
import { needsAttention, serviceCounts } from './presentation.ts';
import { serviceReasonLabel } from './pages.tsx';
import type { OperationsAPI } from './operations.ts';

const stateText: Record<ServiceHealth['state'],string>={online:'正常',degraded:'部分受限',offline:'無法連線',unknown:'尚未確認',disabled:'已停用'};
const tone: Record<ServiceHealth['state'],StatusTone>={online:'good',degraded:'warning',offline:'offline',unknown:'unknown',disabled:'disabled'};
const serviceNames: Record<ServiceHealth['id'],string>={security:'Security (OIDC)',core:'Core Service',backend:'Backend Service',processing:'Processing API',booru:'Moebooru',scanner:'Security Scanner',workers:'Workers / Queue',ai:'AI Providers'};
const probeNames: Record<ProbePath,string>={
  '/core/v1/posts':'Core 圖庫讀取','/core/v1/readiness':'Core 上傳就緒',
  '/v1/frontend/readiness':'多服務就緒彙整（Security/Core/Backend）','/health/live':'API Liveness','/health/ready':'API Readiness','/v1/booru/posts':'Booru 讀取','/v1/system/health':'角色健康快照','/v1/system/ai':'AI 能力快照','/v1/frontend/diagnostics':'本機 Gateway 診斷','/v1/system/messaging':'Messaging 快照'
};
const date=(s:string|null|undefined)=>s&&Number.isFinite(Date.parse(s))?new Date(s).toLocaleString('zh-TW',{hour12:false}):'未觀測';
const duration=(ms:number|null|undefined)=>ms==null?'—':ms+' ms';
export function PingMonitor({status}:{status:StatusController}){
  const snap=useSyncExternalStore(status.subscribe,status.getSnapshot);
  const [issues,setIssues]=useState(false);
  const counts=serviceCounts(snap.services),history=snap.history??[],offlineMode=snap.reason==='adapter_not_installed';
  const services=issues?snap.services.filter(s=>needsAttention(s.state)):snap.services;
  return <>
    <PageHeader headingLevel={2} eyebrow="SYSTEM / MONITOR" title="Ping Monitor" description="使用既有 HTTP 健康檢查；不發送 ICMP、不執行模型測試。" action={<button type="button" className="button" disabled={snap.checking||offlineMode} onClick={()=>void status.check()}>{snap.checking?'檢查中…':'立即檢查'}</button>}/>
    <section className="panel panel-body monitor-summary" aria-label="連線摘要">
      <CompactToolbar label="連線狀態"><StatusIndicator tone={tone[snap.state]} label={offlineMode?'離線模式':stateText[snap.state]}/><span className="muted small">{snap.checking?'檢查中；顯示上次觀測 · ':''}最後檢查：{date(snap.checkedAt)}</span></CompactToolbar>
      <SummaryStrip label="服務狀態數量" compact items={[
        {id:'online',label:'正常',value:counts.online},{id:'degraded',label:'受限',value:counts.degraded},{id:'unknown',label:'未知',value:counts.unknown},{id:'offline',label:'無法連線',value:counts.offline},{id:'disabled',label:'停用',value:counts.disabled}
      ]}/>
      {offlineMode?<Notice>獨立離線模式不會發送 HTTP 健康探測。</Notice>:snap.state==='offline'?<Notice>目前無法取得後端快照；不能判定所有服務或程序都已停止。</Notice>:null}
    </section>
    <section className="panel panel-body monitor-services">
      <CompactToolbar label="服務篩選"><h2>服務健康</h2><label className="checkbox-label"><input type="checkbox" checked={issues} onChange={e=>setIssues(e.target.checked)}/>只看需注意</label></CompactToolbar>
      {services.length===0?<p className="muted small">沒有符合篩選的服務。</p>:services.map(service=><ResourceRow key={service.id} primary={serviceNames[service.id]}
        secondary={<><span>{serviceReasonLabel(service.reason)}</span><div className="monitor-history-strip" aria-label="近期服務健康觀測">{history.map((entry,i)=>{
          const state=entry.services.find(s=>s.id===service.id)?.state??'unknown';
          return <span key={i} className={'monitor-sample monitor-'+state} title={date(entry.observedAt)+' · '+stateText[state]} aria-label={date(entry.observedAt)+' · '+stateText[state]}/>;
        })}</div><TechnicalDetails title="診斷代碼"><PropertyList items={[['Reason code', <code>{service.reason}</code>]]}/></TechnicalDetails></>}
        status={<Badge tone={tone[service.state]}>{stateText[service.state]}</Badge>}/>)}
      <p className="small muted">最近最多 {healthHistoryLimit} 次已完成的共用健康檢查；僅保留本次工作階段。樣本間隔不一定固定，顏色不代表持續 uptime。</p>
    </section>
    <section className="panel panel-body monitor-probes">
      <h2>HTTP 探測</h2>
      {probePaths.filter(path => !snap.probes?.length || snap.probes.some(p => p.path === path)).map(path=>{
        const p=snap.probes?.find(p=>p.path===path);
        const samples=history.map(h=>h.probes.find(p=>p.path===path)?.elapsedMs??null);
        const maximum=Math.max(1,...samples.filter((n):n is number=>n!==null));
        return <ResourceRow key={path} primary={probeNames[path]} secondary={<><span>{p?serviceReasonLabel(p.reason):'尚未送出探測'}</span><div className="monitor-latency" role="img" aria-label={samples.length?samples.map(n=>duration(n)).join('、'):'無延遲樣本'}>
          {samples.map((n,i)=><span key={i} className={n===null?'monitor-no-sample':''} style={n===null?undefined:{height:Math.max(2,n/maximum*100)+'%'}} title={duration(n)} aria-hidden="true"/>)}
        </div><TechnicalDetails title="端點與診斷代碼"><PropertyList items={[['Endpoint', <code>{path}</code>], ...(p ? [['Reason code', <code>{p.reason}</code>] as const] : [])]}/></TechnicalDetails></>} status={<><Badge tone={p?.state==='responded'?'good':p?.state==='unavailable'?'offline':'unknown'}>{p?.state==='responded'?'取得回應':p?.state==='unavailable'?'未取得回應':'尚未確認'}</Badge><strong className="monitor-ms">{duration(p?.elapsedMs)}</strong></>}/>;
      })}
      <p className="muted small">延遲為瀏覽器經本機 Gateway 取得並解析 JSON 的時間；各列依自身樣本最大值縮放。灰色空缺不是 0 ms。收到 JSON 不等於 readiness、安全掃描、Provider 或 Worker 成功；權限不足亦不是服務停機。</p>
      <TechnicalDetails title="近期整體健康紀錄" summary={history.length+' 筆'}><ol className="operations-list">{[...history].reverse().map((h,i)=><li key={i}>{date(h.observedAt)} · {stateText[h.state]}</li>)}</ol></TechnicalDetails>
    </section>
  </>;
}
function Capacity({label,used,total}:{label:string;used:number|null;total:number|null}){
  const known=used!==null&&total!==null&&total>0&&used>=0&&used<=total;
  return <div className="monitor-capacity"><strong>{label}</strong><span>{used===null?'未確認':formatBytes(used)} / {total===null?'未確認':formatBytes(total)}</span>{known?<progress aria-label={label} max={total} value={used}/>:<small className="muted">比例未確認</small>}</div>;
}
export function ResourcesPanel({api}:{api:OperationsAPI}){
  const result=useRequest(useCallback((signal:AbortSignal)=>api.readStorage({signal}),[api]));
  const fs=result.data?.artifacts.filesystem;
  const fsTotal=fs?.total??null,fsFree=fs?.free??null;
  const fsUsed=fsTotal!==null&&fsFree!==null&&fsTotal>=fsFree?fsTotal-fsFree:null;
  return <>
    <section className="panel panel-body">
      <CompactToolbar label="資源觀測"><h2>儲存容量</h2><button type="button" className="button" disabled={result.phase==='loading'} onClick={result.refresh}>重新讀取</button></CompactToolbar>
      {result.phase==='loading'?<Loading/>:result.phase==='error'?<OfflineState compact error={result.error} retry={result.refresh}/>:<>
        <p className="small muted">觀測時間：{date(result.data.generatedAt)}</p>
        <Capacity label="Staging 已用／配額" used={result.data.staging.used} total={result.data.staging.quota}/>
        <Capacity label="Artifact filesystem 已用／總容量" used={fsUsed} total={fsTotal}/>
        <PropertyList items={[['Staging Reserved',result.data.staging.reserved===null?'未確認':formatBytes(result.data.staging.reserved)],['Artifact bytes',result.data.artifacts.total===null?'未確認':formatBytes(result.data.artifacts.total)],['Volume free',fsFree===null?'未確認':formatBytes(fsFree)]]}/>
      </>}
    </section>
    <section className="panel panel-body"><h2>主機與程序資源</h2>
      {['CPU','RAM / RSS','GPU / VRAM','主機磁碟 I/O','Network I/O'].map(label=><ResourceRow key={label} primary={label} secondary="目前監控 API 未提供此量測" status={<Badge tone="disabled">尚未支援</Badge>}/>)}
      <Notice>不讀取瀏覽器硬體資訊代替後端量測，不直接連線 Prometheus、Podman、資料庫或 Broker。</Notice>
    </section>
  </>;
}
