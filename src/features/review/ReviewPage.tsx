import { EntityManagement } from './EntityManagement.tsx';
import type { GraphAPI } from '../graph/index.ts';
import { useRef, useState } from 'react';
import type { ReviewAPI, ReviewItem, ReviewState } from './contract.ts';
import { Link } from '../../shared/navigation.tsx';
import { useExplicitRead } from '../../shared/ui/useExplicitRead.ts';
import { safeError } from '../../core/errors.ts';
export function ReviewPage({api,adminWrites,graph}:{api:ReviewAPI|null;adminWrites:()=>Promise<boolean>;graph:GraphAPI|null}) {
  const [filter,setFilter]=useState<ReviewState>('open'),[note,setNote]=useState(''),[choice,setChoice]=useState<{id:string;decision:'approve'|'reject'}|null>(null);
  const [message,setMessage]=useState(''),[busy,setBusy]=useState(false),[allowed,setAllowed]=useState(false),[unknown,setUnknown]=useState<string|null>(null);
  const lock=useRef(false),read=useExplicitRead<readonly ReviewItem[]>();
  async function reload(state:ReviewState) { if(!api||lock.current)return;setChoice(null);setAllowed(false);await read.load(async ctx=>{const items=await api.listItems({state,limit:50},ctx);return items;});try{setAllowed(await adminWrites());}catch{setAllowed(false);} }
  async function decide(){if(!api||!choice||!allowed||unknown||lock.current||read.state.phase!=='ready'||!read.state.data.some(x=>x.id===choice.id&&x.state==='open'))return;
    lock.current=true;setBusy(true);const intent=choice;setChoice(null);setMessage('');
    try { if(!await adminWrites()){setAllowed(false);setMessage('管理寫入未開啟。');return;}const result=await api.decide(intent.id,intent.decision,note.trim());if(result.kind==='ambiguous'){setUnknown(intent.id);setMessage('結果未知；停止重送。請重新讀取審核狀態。');}else{setMessage('後端已確認 '+result.value.state);setNote('');} }
    catch(e){setMessage(safeError(e).message);} finally{lock.current=false;setBusy(false);await reload(filter);}
  }
  const items=read.state.phase==='ready'?read.state.data:[];
  return <section className="panel panel-body"><h1>Review Center / 審核中心</h1><p>需要管理員讀取權限。審核決策須啟用本機管理寫入；不會自動接受候選。</p>
    <label>狀態 <select value={filter} disabled={busy} onChange={e=>{setFilter(e.target.value as ReviewState);setChoice(null);read.clear();setAllowed(false);}}><option value="open">待審核</option><option value="approved">已接受</option><option value="rejected">已拒絕</option></select></label><button className="button primary" disabled={!api||busy||read.state.phase==='loading'} onClick={()=>void reload(filter)}>讀取審核</button>
    {!api&&<p role="status">離線模式：審核不可用。</p>}{read.state.phase==='loading'&&<p>讀取中…</p>}{read.state.phase==='error'&&<p role="alert">{read.state.message}</p>}{message&&<p role="status">{message}</p>}
    {unknown&&<p role="alert">待查證項目：{unknown}。請查閱已接受／拒絕清單；本次工作區不再送出其他決策。</p>}
    {!allowed&&<p>尚未確認管理寫入可用。</p>}
    {api&&graph&&<EntityManagement api={api} graph={graph} writable={allowed&&!busy&&!unknown&&read.state.phase==='ready'} onChanged={()=>{void reload(filter);}}/>}
    {read.state.phase==='ready'&&<ul className="operations-list">{items.map(it=><li key={it.id}><strong>{it.kind} · {it.state}</strong><p>{it.id} · {it.createdAt}</p>{[it.nodeA,it.nodeB].filter(Boolean).map((n,i)=><p key={i}><Link href={'/graph?node='+n}>{n}</Link></p>)}<details><summary>候選證據</summary><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(it.payload,null,2).slice(0,16000)}</pre></details><div className="button-row">{(['approve','reject'] as const).map(decision=><button key={decision} className="button" disabled={!allowed||busy||!!unknown||it.state!=='open'} onClick={()=>{setNote('');setChoice({id:it.id,decision});}}>{decision==='approve'?'接受':'拒絕'}</button>)}</div></li>)}</ul>}
    {choice&&<div role="group" aria-label="確認審核"><p>確認 {choice.decision==='approve'?'接受':'拒絕'} {choice.id}？這可能改變實體關聯。</p><label>備註 <input maxLength={512} value={note} onChange={e=>setNote(e.target.value)}/></label><button className="button primary" disabled={busy||!allowed||!!unknown} onClick={()=>void decide()}>確認一次</button><button className="button" onClick={()=>setChoice(null)}>返回</button></div>}
  </section>;
}
