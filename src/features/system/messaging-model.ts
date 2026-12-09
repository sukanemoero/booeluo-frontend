import { array, record } from '../../infrastructure/http/client.ts';

const count=(v:unknown):number|null=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?v:null;
const name=(v:unknown):string|null=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,159}$/.test(v)?v:null;
const code=(v:unknown):string|null=>typeof v==='string'&&/^[a-z0-9_-]{1,80}$/i.test(v)?v:null;
const stamp=(v:unknown):string|null=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|[+-]\d\d:\d\d)$/.test(v)?v:null;
const optionalArray=(v:unknown):unknown[]|null=>v==null?null:array(v);
export type MessagingOverview=ReturnType<typeof mapMessagingOverview>;
export type MessagingObservation=Readonly<{data:MessagingOverview;error:null}>|Readonly<{data:null;error:string}>;
/** Keep only the known diagnostic projection; no broker URLs, route descriptions,
 * raw errors or unbounded arbitrary configuration. Missing counters stay null. */
export function mapMessagingOverview(raw:unknown){
  const root=record(raw);
  return {generatedAt:stamp(root.generated_at),backends:array(root.backends).map(v=>{
    const b=record(v),o=record(b.outbox),broker=record(b.broker);
    const streams=optionalArray(broker.streams)?.map(v=>{
      const s=record(v);
      const consumers=optionalArray(s.consumers)?.map(v=>{
        const c=record(v);return {name:name(c.name),pending:count(c.num_pending),unacked:count(c.num_ack_pending),redelivered:count(c.num_redelivered),waiting:count(c.num_waiting)};
      })??null;
      return {name:name(s.name),messages:count(s.messages),bytes:count(s.bytes),consumers};
    })??null;
    return {name:name(b.name),status:code(broker.status),errorCode:code(broker.error_code),truncated:typeof broker.truncated==='boolean'?broker.truncated:null,
      outbox:{pending:count(o.pending),claimed:count(o.claimed),dead:count(o.dead),publishedLastHour:count(o.published_last_hour),oldestPendingAt:stamp(o.oldest_pending_at)},
      streams,routes:optionalArray(b.routes)?.map(v=>{const r=record(v);return {revision:count(r.revision),createdAt:stamp(r.created_at)};})??null};
  })};
}
export function brokerNeedsAttention(b:MessagingOverview['backends'][number]):boolean {
  return (b.status!=='ok'&&b.status!=='not_configured')||b.outbox.dead===null||b.outbox.dead>0||b.truncated===true||b.streams?.some(s=>s.consumers?.some(c=>(c.redelivered??0)>0))===true;
}
