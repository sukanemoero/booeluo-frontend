import { useSyncExternalStore } from 'react';
import { Badge, formatBytes, Notice } from '../../shared/ui/common.tsx';
import { DisclosureGroup, PropertyList, SummaryStrip, TechnicalDetails, TreeView } from '../../shared/ui/Information.tsx';
import type { StatusController } from './status.ts';
import { brokerNeedsAttention } from './messaging-model.ts';
const display=(v:string|number|null|undefined)=>v==null?'未確認':String(v);
const bytes=(v:number|null)=>v===null?'未確認':formatBytes(v);
export function MessagingPanel({status}:{status:StatusController}){
  const snapshot=useSyncExternalStore(status.subscribe,status.getSnapshot),observed=snapshot.messaging;
  return <section className="panel panel-body"><div className="operations-toolbar"><h2>Messaging / Outbox</h2><button className="button" type="button" disabled={snapshot.checking} onClick={()=>void status.check()}>{snapshot.checking?'更新中':'重新檢查'}</button></div>
    {!observed?.data?<Notice>尚未確認 Messaging 資料{observed?.error?`：${observed.error}`:''}。離線、未配置、權限不足與零積壓不是同一狀態。</Notice>:<>
      <p className="muted small">觀測時間：{display(observed.data.generatedAt)} · {snapshot.checking?'正在更新；下列為前次快照':'後端快照'}</p>
      {observed.data.backends.length===0?<p>未回報 Messaging backend；不等於零積壓。</p>:<DisclosureGroup label="Messaging backends" items={observed.data.backends.map((b,i)=>({
        id:`${b.name??'unknown'}:${i}`,title:<>{display(b.name)} <Badge tone={b.status==='ok'?'good':brokerNeedsAttention(b)?'warning':'neutral'}>{b.status==='ok'?'Broker 正常':b.status==='not_configured'?'未配置':display(b.status)}</Badge></>,
        summary:`Pending ${display(b.outbox.pending)} · Dead ${display(b.outbox.dead)}${b.truncated===true?' · 明細截斷':''}${b.errorCode?` · ${b.errorCode}`:''}`,
        defaultOpen:brokerNeedsAttention(b),children:<>
          <SummaryStrip label="Outbox" items={[
            {id:'pending',label:'等待發布',value:display(b.outbox.pending)}, {id:'claimed',label:'已領取',value:display(b.outbox.claimed)}, {id:'dead',label:'Dead messages',value:display(b.outbox.dead)}, {id:'published',label:'最近一小時發布',value:display(b.outbox.publishedLastHour)},
          ]}/><p className="small">最舊等待項目：{display(b.outbox.oldestPendingAt)}</p>
          {b.truncated===true&&<Notice>Broker 明細已截斷；下列不是完整清單。</Notice>}
          {b.streams===null?<p>未提供 Stream 明細。</p>:b.streams.length===0?<p>沒有回報 Stream。</p>:<TreeView label="Streams / Consumers" nodes={b.streams.map((s,j)=>({
            id:`${s.name??'unknown'}:${j}`,title:display(s.name),summary:`${display(s.messages)} messages · ${bytes(s.bytes)} · ${s.consumers===null?'Consumer 明細未取得':`${s.consumers.length} 筆 Consumer`}`,
            defaultOpen:s.consumers?.some(c=>(c.redelivered??0)>0)===true,
            ...(s.consumers===null||s.consumers.length===0?{}:{children:s.consumers.map((c,k)=>({id:`${c.name??'unknown'}:${k}`,title:display(c.name),summary:`${display(c.pending)} pending · ${display(c.unacked)} awaiting ack · ${display(c.redelivered)} redelivered · ${display(c.waiting)} waiting`}))}),
          }))}/>}
          <TechnicalDetails title="Route revisions" summary={b.routes===null?'未取得':`${b.routes.length} 筆`}><PropertyList items={(b.routes??[]).map(r=>[`Revision ${display(r.revision)}`,display(r.createdAt)] as const)}/></TechnicalDetails>
        </>,
      }))}/>}
    </>}
    <p className="muted small">資料來自既有管理健康探測，不直接連接 Broker；佇列數量與重新傳送不等同於任務失敗率。</p>
  </section>;
}
