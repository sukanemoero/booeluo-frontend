import { useCallback,useEffect,useRef,useState } from 'react';
import { safeError } from '../../core/errors.ts';
import { useRefreshingRequest } from '../../shared/use-request.ts';
import type { CoreRegistryAPI,CoreResource,CoreRuntimeStatus } from '../core-registry/index.ts';

const labels:Readonly<Record<string,string>>={
  valid:'有效',compatible:'靜態檢查相容',unsupported:'執行設定不支援或政策不符',role_not_selected:'需選擇 Profile 工作角色',
  allowed:'符合部署端點政策',blocked:'政策阻擋',not_required:'無憑證參照',
  metadata_available:'固定版本存在（僅 Metadata）',unpinned:'尚未固定憑證版本',missing:'缺少或已撤銷',unavailable:'無法確認',
  configured:'帳戶已設定且有剩餘額度',no_paid_capacity:'無剩餘付費額度',attempts_exhausted:'嘗試額度已耗盡',
  not_probed:'未主動探測',not_operator_approved:'未列入管理員探測清單',custom_tls_not_probed:'自訂 TLS 未探測',
  rate_limited:'探測頻率受限',unreachable:'TCP 未連通',tcp_reachable:'TCP 已連通',system_tls_failed:'系統信任 TLS 未通過',system_tls_reachable:'系統信任 TLS 已連通',
  not_observed:'近 7 天無自己的推論紀錄',dispatched:'已派發，結果未確認',succeeded:'最近一次推論成功',failed:'最近一次推論失敗',
  unknown:'最近一次結果不明',not_sent:'最近一次未送出',
};
function summary(value:CoreRuntimeStatus){
  if(value.adapter==='unsupported'||value.destination==='blocked'||value.credential==='missing'||value.credential==='unpinned'||value.budget==='missing'||value.budget==='attempts_exhausted')return '設定或執行前置條件受阻';
  if(value.credential==='unavailable'||value.budget==='unavailable'||value.observation.state==='unavailable')return '部分狀態未確認';
  if(value.budget==='no_paid_capacity')return '無剩餘付費額度';
  return labels[value.observation.state];
}
function time(value:string){return new Date(value).toLocaleString();}

// Compact rows fetch only on explicit request: no N+1 background polling.
// Detail is a passive authority/ledger read, never an implicit socket probe.
export function RuntimeStatusPanel({api,resource,compact=false}:{api:CoreRegistryAPI;resource:CoreResource;compact?:boolean}){
  const [opened,setOpened]=useState(!compact);
  const revision=resource.activeRevisionId;
  const read=useRefreshingRequest(useCallback((signal:AbortSignal)=>opened&&revision!==null&&api.getRuntimeStatus?
    api.getRuntimeStatus(resource.id,revision,{signal}):Promise.resolve(null),[api,opened,resource.id,revision]));
  const [probe,setProbe]=useState<CoreRuntimeStatus|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null);
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>{active.current?.abort();active.current=null;},[api,resource.id,revision]);
  if(resource.state!=='active'||revision===null||!api.getRuntimeStatus)return <span className="small muted">尚無 Active Revision</span>;
  const value=probe??(read.phase==='success'&&!read.checking?read.data:null);
  const matching=value&&value.resourceId===resource.id&&value.revisionId===revision&&value.kind===resource.kind?value:null;
  function refresh(){setProbe(null);setError(null);if(opened)read.refresh();else setOpened(true);}
  async function runProbe(){
    if(active.current||!api.probeRuntimeTransport||revision===null||resource.kind!=='connection')return;
    const c=new AbortController();active.current=c;setBusy(true);setError(null);setProbe(null);
    try{
      const result=await api.probeRuntimeTransport(resource.id,revision,{signal:c.signal});
      if(!c.signal.aborted)setProbe(result);
    }catch(e){if(!c.signal.aborted)setError(safeError(e).message);}
    finally{if(active.current===c){active.current=null;setBusy(false);}}
  }
  if(compact)return <div>
    {!opened?<button type="button" className="button small-button" onClick={refresh}>查狀態</button>:<>
      {read.checking?<span className="small muted">查證中…</span>:matching?<span className="small">{summary(matching)}<small className="muted" style={{display:'block'}}>{time(matching.checkedAt)}</small></span>:<span className="small muted">無法確認</span>}
      <button type="button" className="button small-button" disabled={read.checking} onClick={refresh}>更新</button>
    </>}
  </div>;
  return <section className="ai-card ai-card-pad" aria-label="執行狀態">
    <div className="ai-section-header"><div><h2>Runtime status</h2><p>Active Revision #{revision} · 與目前未儲存的草稿分開</p></div>
      <div className="button-row">
        <button type="button" className="button small-button" disabled={busy||read.checking} onClick={refresh}>重新查證</button>
        {resource.kind==='connection'&&api.probeRuntimeTransport&&<button type="button" className="button small-button" disabled={busy||read.checking} onClick={()=>void runProbe()}>{busy?'探測中…':'測試 TCP／TLS'}</button>}
      </div>
    </div>
    {error&&<p role="alert">{error}</p>}
    {busy||read.checking?<p role="status">查證中…</p>:read.phase==='error'&&!probe?<p role="status">{read.error.message}（未取得狀態，不代表離線）</p>:matching&&<>
      <dl className="ai-summary-list">
        {([['Registry 結構',matching.registry],['Runtime／Adapter',matching.adapter],['端點政策',matching.destination],['憑證版本',matching.credential],['預算帳戶',matching.budget],['TCP／TLS',matching.transportProbe],['最近推論',matching.observation.state]] as const).map(([title,value])=>
          <div key={title}><dt>{title}</dt><dd>{labels[value]??value}</dd></div>)}
      </dl>
      <p className="small muted">檢查時間：{time(matching.checkedAt)} · {matching.connectionCount} 個固定 Connection 修訂。
        {matching.observation.observedAt&&' 最近請求：'+time(matching.observation.observedAt)+(matching.observation.httpStatus?' · HTTP '+matching.observation.httpStatus:'')}</p>
    </>}
    <p className="small muted">狀態只涵蓋目前授權的相依圖，以及你自己最近 7 天的實際請求。Metadata 不驗證 API key、Worker 讀取權限或模型可用性。TCP／TLS 測試只對管理員明確核准的 Connection 開啟連線，不發送 HTTP、憑證或推論資料。</p>
  </section>;
}
