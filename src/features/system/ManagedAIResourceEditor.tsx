import { useCallback,useEffect,useState } from 'react';
import type { FormEvent } from 'react';
import { aiBindings,aiItems,aiObject,vectorBindings,validAIID,type AIBinding,type AIDefinition,type AIKind,type AIObject,type AIRef,type AIPrices,type AIConnection,type AIAdapterOptions } from '../../core/managed-ai.ts';
import { useRequest } from '../../shared/use-request.ts';
import { AppError } from '../../core/errors.ts';
import { AIActionResult,AIFields,AIProperties,AIWriteReason,BindingField,RefFields,readRef,textValue,numValue,useAIAction } from './managed-ai-ui.tsx';
import type { ManagedAIAPI } from './managed-ai.ts';
import { display, resourceVM } from './managed-ai-view-model.ts';

const singular={connections:'connection',models:'model',profiles:'profile',strategies:'strategy'} as const;
const emptyRef={id:'',revision:0};
export function RevisionPicker({api,kind,label,value,onChange}:{api:ManagedAIAPI;kind:AIKind;label:string;value:AIRef;onChange:(r:AIRef)=>void}){
 const [after,setAfter]=useState<string|undefined>();
 const list=useRequest(useCallback(signal=>api.list(kind,after,{signal}),[api,kind,after]));
 return <div><RefFields label={label+'（精確版本）'} value={value} onChange={onChange}/><label>從已儲存 {kind} 選擇
 <select value="" onChange={e=>{const row=list.phase==='success'?aiItems(list.data.items).find(r=>r.id===e.target.value):undefined;const ref=readRef(row);if(ref)onChange(ref);}}>
 <option value="">手動輸入，或選擇最新 Revision</option>{list.phase==='success'&&aiItems(list.data.items).map(r=><option value={String(r.id)} key={String(r.id)}>{String(r.id)} · r{String(r.revision)}</option>)}</select></label>
 {list.phase==='error'&&<p className="muted">清單無法讀取；仍可指定已知的精確版本。</p>}
 {list.phase==='success'&&typeof list.data.next_after==='string'&&list.data.next_after&&<button type="button" className="button" onClick={()=>setAfter(String(list.data.next_after))}>更多資源</button>}
 {after&&<button type="button" className="button" onClick={()=>setAfter(undefined)}>第一頁</button>}
 </div>;
}
const get=(f:FormData,key:string)=>String(f.get(key)??'').trim();
const required=(v:string)=>{if(!v)throw new AppError('validation','請填寫必要欄位。');return v;};
const validRef=(r:AIRef)=>{if(!readRef(r))throw new AppError('validation','請指定有效 ID 與精確 Revision。');return r;};
export function ResourceEditor({api,kind,draft,seed,enabled,onSaved,onClose}:{api:ManagedAIAPI;kind:AIKind;draft?:AIObject;seed?:AIObject;enabled:boolean;onSaved:()=>void;onClose:()=>void}){
 const def:AIObject=aiObject(aiObject(draft?.definition)?.[singular[kind]])??seed??{};
 const [binding,setBinding]=useState<AIBinding>(aiBindings.includes(def.binding as AIBinding)?def.binding as AIBinding:'vision');
 const [bindings,setBindings]=useState<AIBinding[]>(Array.isArray(def.bindings)?def.bindings.filter((b):b is AIBinding=>aiBindings.includes(b as AIBinding)):['vision']);
 const [parent,setParent]=useState<AIRef>(readRef(def.connection??def.model??def.primary_profile)??emptyRef);
 const [target,setTarget]=useState(textValue(def.target,'openai'));
 const [pricing,setPricing]=useState(!!aiObject(def.prices));
 const action=useAIAction();
 const [latest,setLatest]=useState<AIObject|null>(null);
 useEffect(()=>{
  if(!action.stale||!draft||typeof draft.id!=='string')return;
  const ctrl=new AbortController();
  void api.inspect(kind,draft.id,'head',undefined,undefined,{signal:ctrl.signal}).then(value=>{if(!ctrl.signal.aborted)setLatest(value);},()=>{});
  return ()=>ctrl.abort();
 },[action.stale,api,kind,draft]);
 const isVector=vectorBindings.includes(binding);
 const locked=!enabled||action.busy||action.stale;
 const editing=!!draft;
 const prices:AIObject=aiObject(def.prices)??{};
 const adapterOptions=aiObject(def.adapter);
 const connectionOptions:Pick<AIConnection,'connect_timeout_ms'|'request_timeout_ms'|'max_request_bytes'|'max_response_bytes'>={};
 for(const k of ['connect_timeout_ms','request_timeout_ms','max_request_bytes','max_response_bytes'] as const){const v=def[k];if(typeof v==='number')connectionOptions[k]=v;}
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(locked)return;
  const form=new FormData(e.currentTarget);
  await action.run(editing?'建立新的不可變 Revision？':'建立 AI 資源？',async()=>{
   const id=editing?textValue(draft?.id):get(form,'id');
   if(!validAIID(kind,id))throw new AppError('validation','無效的資源 ID。');
   let definition:AIDefinition;
   if(kind==='connections')definition={connection:{target,dialect:target==='openrouter'?'openrouter':'openai_compatible',base_url:required(get(form,'base_url')),auth:get(form,'auth'),billing:get(form,'billing'),budget_account_id:required(get(form,'budget_account_id')),...connectionOptions}};
   else if(kind==='models'){
    if(!bindings.length)throw new AppError('validation','至少宣告一個 Binding。');
    definition={model:{connection:validRef(parent),model_name:required(get(form,'model_name')),model_revision:required(get(form,'model_revision')),bindings}};
   }else if(kind==='profiles'){
    if(adapterOptions&&binding!==def.binding)throw new AppError('validation','此 Profile 有匯入的進階參數；請建立新 Profile 以更換 Binding。');
    const p:Extract<AIDefinition,{profile:unknown}>['profile']={model:validRef(parent),binding};
    if(adapterOptions)p.adapter=adapterOptions as AIAdapterOptions;
    // Preserve compatible imported typed settings that are not presented by
    // the current binding-specific form. Never carry them to a different binding.
    if(editing&&binding===def.binding){
     if(!isVector){if(typeof def.vector_space_id==='string')p.vector_space_id=def.vector_space_id;if(typeof def.dimensions==='number')p.dimensions=def.dimensions;}
     if(binding!=='rerank'&&typeof def.top_n==='number')p.top_n=def.top_n;
     if(isVector||binding==='rerank'){if(typeof def.temperature==='number')p.temperature=def.temperature;if(typeof def.max_output_tokens==='number')p.max_output_tokens=def.max_output_tokens;}
    }
    const routing=get(form,'routing_only').split(',').map(x=>x.trim()).filter(Boolean);if(routing.length||Array.isArray(def.routing_only))p.routing_only=routing;
    if(isVector){p.vector_space_id=required(get(form,'vector_space_id'));p.dimensions=Number(required(get(form,'dimensions')));}
    else if(binding==='rerank')p.top_n=Number(required(get(form,'top_n')));
    else{if(get(form,'temperature')!=='')p.temperature=Number(get(form,'temperature'));if(get(form,'max_output_tokens')!=='')p.max_output_tokens=Number(get(form,'max_output_tokens'));}
    if(pricing){const v:AIPrices={snapshot:required(get(form,'snapshot'))};for(const key of ['prompt_per_m','completion_per_m','image_per_m','request_usd'] as const){const value=get(form,key);if(value)v[key]=value;}p.prices=v;}
    definition={profile:p};
   }else definition={strategy:{binding,primary_profile:validRef(parent)}};
   return api.save(kind,id,definition,editing?numValue(draft?.revision):null,true);
  },onSaved);
 }
 return <form className="managed-ai-form" onSubmit={e=>{void submit(e);}}>
 <h3>{editing?'編輯並建立新 Revision':'建立 '+singular[kind]}</h3>
 <AIWriteReason enabled={enabled}/>
 <fieldset disabled={locked} className="managed-ai-form">
 <label>資源 ID<input name="id" defaultValue={textValue(draft?.id)} readOnly={editing} required pattern={kind==='connections'?'[a-z][a-z0-9_-]{0,62}':'[a-z0-9][a-z0-9._-]{0,63}'} /></label>
 {editing&&<p>Expected Revision：{String(draft?.revision)}。舊版本不會被覆寫。</p>}
 {kind==='connections'?<>
 <label>Provider 類型<select value={target} onChange={e=>setTarget(e.target.value)}>{['openrouter','groq','litellm','ollama','vllm','openai','custom'].map(t=><option key={t}>{t}</option>)}</select></label>
 <p>Dialect：{target==='openrouter'?'openrouter':'openai_compatible'}</p>
 <label>核准 Base URL<input name="base_url" type="url" defaultValue={textValue(def.base_url)} required maxLength={1024} placeholder="https://example.invalid/v1"/></label>
 <p className="muted">只允許部署政策核准的 endpoint，勿在 URL 放入秘密或 query。</p>
 <div className="managed-ai-grid"><label>認證方式<select name="auth" defaultValue={textValue(def.auth,'api_key')}><option>api_key</option><option>none</option></select></label>
 <label>計費模式<select key={target} name="billing" defaultValue={target==='openrouter'?textValue(def.billing,'reported'):def.billing==='free'?'free':'estimated'}>{(target==='openrouter'?['reported','estimated','free']:['estimated','free']).map(x=><option key={x}>{x}</option>)}</select></label></div>
 <label>預算帳戶<input name="budget_account_id" defaultValue={textValue(def.budget_account_id)} required pattern="[a-z][a-z0-9_-]{0,62}"/></label>
 {Object.keys(connectionOptions).length>0&&<details><summary>匯入的 Transport Limits（儲存時保留）</summary><AIProperties items={[
 ['Connect timeout ms',display(connectionOptions.connect_timeout_ms)],['Request timeout ms',display(connectionOptions.request_timeout_ms)],['Max request bytes',display(connectionOptions.max_request_bytes)],['Max response bytes',display(connectionOptions.max_response_bytes)]
 ]}/></details>}
 </>:kind==='models'?<>
 <RevisionPicker api={api} kind="connections" label="Connection" value={parent} onChange={setParent}/>
 <label>Model ID<input name="model_name" defaultValue={textValue(def.model_name)} required maxLength={128}/></label><label>上游模型 Revision<input name="model_revision" defaultValue={textValue(def.model_revision)} required maxLength={128}/></label>
 <fieldset><legend>Declared Bindings（不等同已驗證）</legend><div className="managed-ai-grid">{aiBindings.map(b=><label className="checkbox-label" key={b}><input type="checkbox" checked={bindings.includes(b)} onChange={e=>setBindings(current=>e.target.checked?[...current,b]:current.filter(x=>x!==b))}/>{b}</label>)}</div></fieldset>
 </>:kind==='profiles'?<>
 <RevisionPicker api={api} kind="models" label="Model" value={parent} onChange={setParent}/><BindingField value={binding} onChange={setBinding}/>
 {adapterOptions&&<div className="managed-ai-subsection"><p className="muted">此 Profile 有匯入的 Adapter Options，儲存時完整保留；若要變更 Binding，請建立新 Profile。</p><AIFields data={adapterOptions}/></div>}
 <label>Routing only（逗號分隔，上游白名單仍由後端驗證）<input name="routing_only" defaultValue={Array.isArray(def.routing_only)?def.routing_only.join(', '):''}/></label>
 {isVector?<><label>Vector Space ID<input name="vector_space_id" required defaultValue={textValue(def.vector_space_id)} pattern="[a-z0-9][a-z0-9._-]{0,63}"/></label><label>Dimensions<input type="number" name="dimensions" min={1} max={16000} required defaultValue={typeof def.dimensions==='number'?def.dimensions:''}/></label><p>同維度不代表向量相容，後端驗證為準。</p></>:binding==='rerank'?<label>Top N<input type="number" name="top_n" min={1} max={100} required defaultValue={numValue(def.top_n)||10}/></label>:<div className="managed-ai-grid"><label>Max Output Tokens<input name="max_output_tokens" type="number" min={0} max={binding==='vision'?65536:32768} defaultValue={typeof def.max_output_tokens==='number'?def.max_output_tokens:''}/></label><label>Temperature<input name="temperature" type="number" min={0} max={2} step="any" defaultValue={typeof def.temperature==='number'?def.temperature:''}/></label></div>}
 <label className="checkbox-label"><input type="checkbox" checked={pricing} onChange={e=>setPricing(e.target.checked)}/>Pricing snapshot</label>
 {pricing&&<div className="managed-ai-grid"><label>Snapshot ID<input required name="snapshot" maxLength={128} defaultValue={textValue(prices.snapshot)}/></label>{['prompt_per_m','completion_per_m','image_per_m','request_usd'].map(k=><label key={k}>{k} USD<input name={k} pattern="[0-9]{1,5}([.][0-9]{1,9})?" defaultValue={textValue(prices[k])}/></label>)}</div>}
 </>:<><BindingField value={binding} onChange={setBinding}/><RevisionPicker api={api} kind="profiles" label="Primary Profile" value={parent} onChange={setParent}/><p>Fixed Primary Strategy。Fallback / Failover 尚未提供。</p></>}
 <div className="button-row"><button className="button" type="submit">儲存 {editing?'新版本':'草稿'}</button></div>
 </fieldset><button className="button" type="button" disabled={action.busy} onClick={onClose}>關閉編輯</button><AIActionResult action={action}/>{latest&&<><h4>重新讀取的目前 Revision</h4><AIProperties items={(resourceVM(kind,latest)?.fields??[]).map(([label,value])=>[label,display(value)] as const)}/><AIFields data={latest}/><p>請比對原草稿，關閉編輯後重新讀取並建立新變更；不會覆寫。</p></>}
 </form>;
}
