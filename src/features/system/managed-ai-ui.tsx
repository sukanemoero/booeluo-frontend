import { useCallback,useRef,useState } from 'react';
import type { ReactNode } from 'react';
import { safeError } from '../../core/errors.ts';
import { aiObject,aiItems,aiID,aiBindings,type AIObject,type AIValue,type AIRef,type AIBinding } from '../../core/managed-ai.ts';
import { useRequest,type RequestState } from '../../shared/use-request.ts';
import { Loading,OfflineState } from '../../shared/ui/common.tsx';
import { CopyableValue, PropertyList, ResourceRow, CompactToolbar } from '../../shared/ui/Information.tsx';
import { display, observedBool, observedCount, observedText, refLabel, exactRef, resourceVM, configurationVM, testVM, yesNo } from './managed-ai-view-model.ts';

export function AIValueView({value}:{value:AIValue}):ReactNode{
 if(value===null)return '未確認';
 if(typeof value==='boolean')return value?'是':'否';
 if(typeof value==='string'||typeof value==='number')return String(value)||'未回報';
 if(Array.isArray(value))return value.length?<ul className="operations-list">{value.map((v,i)=><li key={i}><AIValueView value={v}/></li>)}</ul>:<span className="muted">無項目</span>;
 return <RawFields data={value}/>;
}
const names:Record<string,string>={id:'識別碼',revision:'Revision',draft_revision:'Draft Revision',configuration:'Active Release',observations:'執行角色觀測',runtime_verified:'Runtime Verified',status:'狀態',stale:'已過期',configured:'已配置',ready:'就緒',code:'安全錯誤代碼',generation:'Credential Generation',cost_usd:'實際回報 USD',estimated_usd:'估計 USD',cost_status:'費用狀態',settlement:'結算狀態',models:'Discovery 候選（未驗證能力）',execution_profile_id:'Physical Execution Profile',source:'Selection Source',vector_space_id:'Vector Space'};
function RawFields({data}:{data:AIObject}){
 return <dl className="managed-ai-fields">{Object.entries(data).filter(([k])=>!['items','next_after','next_before'].includes(k)).map(([k,v])=><div key={k}><dt>{names[k]??k}</dt><dd><AIValueView value={v}/></dd></div>)}</dl>;
}
/** Only for already allowlisted ManagedAIAPI response data; never raw HTTP or form inputs. */
export function AIFields({data}:{data:AIObject}){
 const [open,setOpen]=useState(false);
 return <details className="managed-ai-diagnostics" onToggle={e=>setOpen(e.currentTarget.open)}><summary>技術診斷（已授權欄位）</summary>{open&&<RawFields data={data}/>}</details>;
}
export function AIProperties({items}:{items:readonly (readonly [string,ReactNode])[]}){
 return <PropertyList items={items}/>;
}
export function AICopy({label,value}:{label:string;value:string|null}){
 return value?<CopyableValue label={label} value={value}/>:<>未確認</>;
}
export function AISection({title,refresh,children}:{title:string;refresh?:()=>void;children:ReactNode}){
 return <section className="panel panel-body managed-ai-section"><CompactToolbar label={title}><h2>{title}</h2>{refresh&&<button type="button" className="button" onClick={refresh}>重新讀取</button>}</CompactToolbar>{children}</section>;
}
/** Reuse the abortable request hook, but never enable an operation from
 * a previous loader/cursor/generation during the render before its effect runs. */
export function useAIRequest<T>(load:(signal:AbortSignal)=>Promise<T>):RequestState<T>&{refresh:()=>void}{
 const [generation,setGeneration]=useState(0);
 const tagged=useCallback(async(signal:AbortSignal)=>({value:await load(signal),load,generation}),[load,generation]);
 const state=useRequest(tagged);
 const refresh=useCallback(()=>setGeneration(n=>n+1),[]);
 if(state.phase==='success'){
  if(state.data.load!==load||state.data.generation!==generation)return {phase:'loading',data:null,error:null,refresh};
  return {phase:'success',data:state.data.value,error:null,refresh};
 }
 return {...state,refresh};
}
export function AIRead<T>({state,children}:{state:RequestState<T>&{refresh:()=>void};children:(data:T)=>ReactNode}){
 return state.phase==='loading'?<Loading/>:state.phase==='error'?<OfflineState compact error={state.error} retry={state.refresh}/>:<>{children(state.data)}</>;
}
export function AIPage({data,choose,summary,cursor,setCursor}:{data:AIObject;choose?:(row:AIObject)=>ReactNode;summary?:(row:AIObject)=>ReactNode;cursor?:string|number|undefined;setCursor?:(v:string|number|undefined)=>void}){
 const rows=aiItems(data.items);
 return <>{Object.hasOwn(data,'items')&&(rows.length?<ul className="managed-ai-rows">{rows.map((row,i)=><li key={String(row.id??row.test_id??row.revision??i)+':'+i}><ResourceRow primary={summary?.(row)??('紀錄 '+(i+1))} actions={choose?.(row)}/><AIFields data={row}/></li>)}</ul>:<p>沒有回報項目。</p>)}
 {setCursor&&<div className="button-row">{cursor!==undefined&&<button className="button" type="button" onClick={()=>setCursor(undefined)}>第一頁</button>}{typeof data.next_after==='string'&&data.next_after&&<button className="button" type="button" onClick={()=>setCursor(String(data.next_after))}>下一頁</button>}{typeof data.next_before==='number'&&data.next_before>0&&<button className="button" type="button" onClick={()=>setCursor(Number(data.next_before))}>較早紀錄</button>}</div>}</>;
}
function ActionObservation({data}:{data:AIObject}){
 if(observedCount(data.test_id)!==null){
  const t=testVM(data);
  return <AIProperties items={ [['測試編號',display(t.id)],['模式',display(t.mode)],['資源',refLabel(t.resource)],['後端回報狀態',display(t.status)],['錯誤代碼',display(t.code)]] }/>;
 }
 if(typeof data.valid==='boolean')return <AIProperties items={ [['靜態驗證',data.valid?'通過':'未通過'],['Draft Revision',display(observedCount(data.revision))],['Runtime Verified',yesNo(observedBool(data.runtime_verified))]] }/>;
 if(typeof data.action==='string'&&typeof data.source_revision==='number')return <AIProperties items={ [['發布動作',data.action],['來源 Revision',data.source_revision],['新 Release',display(observedCount(data.revision))],['Runtime Verified（非推論驗證）',yesNo(observedBool(data.runtime_verified))]] }/>;
 if(typeof data.execution_profile_id==='string')return <AIProperties items={ [['選擇來源',display(observedText(data.source))],['Release / Candidate',display(observedCount(data.release))],['Profile',refLabel(exactRef(data.profile))],['Strategy',refLabel(exactRef(data.strategy))],['Physical Profile',<AICopy label="Physical Profile" value={data.execution_profile_id}/>]] }/>;
 if(typeof data.generation==='number')return <AIProperties items={ [['連線',refLabel(exactRef(data.connection))],['Credential Generation',data.generation],['已配置',yesNo(observedBool(data.configured))],['已撤銷',yesNo(observedBool(data.revoked))]] }/>;
 const config=configurationVM(data);
 if(config)return <AIProperties items={ [['Draft Revision',config.revision],['Profiles',config.profiles.length],['Strategies',config.strategies.length],['Bindings',config.bindings.length]] }/>;
 const kind=data.kind;
 if(kind==='connections'||kind==='models'||kind==='profiles'||kind==='strategies'){
  const resource=resourceVM(kind,data);
  if(resource)return <AIProperties items={ [['資源',resource.title],['精確版本',refLabel(resource.ref)]] }/>;
 }
 return <p>請重新讀取相關資源以確認操作結果。</p>;
}
/** A mutation never retries. Conflicts/unknown outcomes require explicit refresh. */
export function useAIAction(){
 const lock=useRef(false),blocked=useRef(false);
 const [busy,setBusy]=useState(false),[stale,setStale]=useState(false),[message,setMessage]=useState(''),[result,setResult]=useState<AIObject|null>(null);
 const run=async(label:string,fn:()=>Promise<AIObject|void>,done?:()=>void)=>{
  if(lock.current||blocked.current||!window.confirm(label))return false;
  lock.current=true;setBusy(true);setMessage('');setResult(null);
  try{const value=await fn();setResult(value??null);setMessage('後端已回覆，請核對最新狀態。');done?.();return true;}
  catch(error){const e=safeError(error);setMessage(e.message);if(e.code==='conflict'||e.code==='acceptance_unknown'){blocked.current=true;setStale(true);}return false;}
  finally{lock.current=false;setBusy(false);}
 };
 const reset=()=>{if(lock.current)return;blocked.current=false;setStale(false);setMessage('');setResult(null);};
 return {busy,stale,message,result,run,reset};
}
export type AIAction=ReturnType<typeof useAIAction>;
export function AIActionResult({action}:{action:AIAction}){
 return <>{action.busy&&<Loading/>}{action.message&&<p role="status">{action.message}</p>}{action.stale&&<p className="muted">請重新讀取並確認差異；不會自動重送。</p>}{action.result&&<><ActionObservation data={action.result}/><AIFields data={action.result}/></>}</>;
}
export function AIWriteReason({enabled}:{enabled:boolean}){
 return !enabled?<p className="muted" role="note">管理操作需要 Live Mode、已確認的管理 API 與 Gateway admin-write opt-in。</p>:null;
}
export function textValue(value:unknown,fallback=''){return typeof value==='string'?value:fallback;}
export function numValue(value:unknown,fallback=0){return typeof value==='number'?value:fallback;}
export function readRef(value:unknown):AIRef|null{const v=aiObject(value);return v&&typeof v.id==='string'&&aiID.test(v.id)&&typeof v.revision==='number'&&Number.isSafeInteger(v.revision)&&v.revision>0?{id:v.id,revision:v.revision}:null;}
export function RefFields({label,value,onChange,optional=false}:{label:string;value:AIRef;onChange:(v:AIRef)=>void;optional?:boolean}){
 return <fieldset className="managed-ai-ref"><legend>{label}</legend><label>ID<input value={value.id} required={!optional} pattern="[a-z0-9][a-z0-9._-]{0,63}" onChange={e=>onChange({...value,id:e.target.value})}/></label><label>Revision<input type="number" min={1} step={1} required={!optional||!!value.id} value={value.revision||''} onChange={e=>onChange({...value,revision:Number(e.target.value)})}/></label></fieldset>;
}
export function BindingField({value,onChange,label='Binding',options=aiBindings}:{value:AIBinding;onChange:(v:AIBinding)=>void;label?:string;options?:readonly AIBinding[]}){
 return <label>{label}<select value={value} onChange={e=>onChange(e.target.value as AIBinding)}>{options.map(x=><option key={x}>{x}</option>)}</select></label>;
}
