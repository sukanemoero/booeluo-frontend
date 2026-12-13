import { useCallback,useState } from 'react';
import { aiBindings,aiItems,aiObject,type AIConfig,type AIObject,type AIRef,type AIBinding } from '../../core/managed-ai.ts';
import { useRequest } from '../../shared/use-request.ts';
import { Notice } from '../../shared/ui/common.tsx';
import { AppError } from '../../core/errors.ts';
import { AIActionResult,AIFields,AIPage,AIRead,AISection,AIWriteReason,BindingField,RefFields,readRef,numValue,useAIAction } from './managed-ai-ui.tsx';
import { RevisionPicker } from './ManagedAIResourceEditor.tsx';
import type { ManagedAIAPI,ResolveInput } from './managed-ai.ts';

function configFrom(data:AIObject):AIConfig{
 const revision=numValue(data.revision,-1);if(!Number.isSafeInteger(revision)||revision<0)throw new AppError('unavailable','配置 Revision 不明。');
 if(!Array.isArray(data.profiles)||!Array.isArray(data.strategies)||!Array.isArray(data.bindings))throw new AppError('unavailable','配置內容不完整。');
 const profiles=data.profiles.map(v=>{const row=aiObject(v),ref=readRef(row?.profile),priority=numValue(row?.priority,-1);if(!ref||!Number.isSafeInteger(priority)||priority<0)throw new AppError('unavailable','Profile 資料不完整。');return {profile:ref,priority};});
 const strategies=data.strategies.map(v=>{const ref=readRef(v);if(!ref)throw new AppError('unavailable','Strategy 資料不完整。');return ref;});
 const bindings=data.bindings.map(v=>{
  const row=aiObject(v),capability=row?.capability as AIBinding;
  if(!row||!aiBindings.includes(capability)||typeof row.auto_first_eligible!=='boolean')throw new AppError('unavailable','Binding 資料不完整。');
  const p=readRef(row.default_profile),s=readRef(row.default_strategy);
  return {capability,auto_first_eligible:row.auto_first_eligible,...(p?{default_profile:p}:{}),...(s?{default_strategy:s}:{})};
 });
 return {revision,profiles,strategies,bindings};
}
const blank={id:'',revision:0};
const refKey=(r:AIRef)=>r.id+'@'+r.revision;
function CandidateSelect({label,refs,value,onChange}:{label:string;refs:AIRef[];value:AIRef|undefined;onChange:(ref:AIRef|undefined)=>void}){
 const key=value?refKey(value):'';
 return <label>{label}<select value={key} onChange={e=>onChange(refs.find(r=>refKey(r)===e.target.value))}><option value="">未指定</option>{refs.map(r=><option key={refKey(r)} value={refKey(r)}>{refKey(r)}</option>)}{value&&!refs.some(r=>refKey(r)===key)&&<option value={key}>{key}（不在候選清單）</option>}</select></label>;
}
function ConfigEditor({api,original,enabled,onSaved,onClose}:{api:ManagedAIAPI;original:AIConfig;enabled:boolean;onSaved:()=>void;onClose:()=>void}){
 const [config,setConfig]=useState<AIConfig>(original);
 const [defaultOnly,setDefaultOnly]=useState(false);
 const [profile,setProfile]=useState<AIRef>(blank),[priority,setPriority]=useState(100);
 const [strategy,setStrategy]=useState<AIRef>(blank);
 const action=useAIAction();
 const locked=!enabled||action.busy||action.stale;
 const addProfile=()=>{if(!readRef(profile)||config.profiles.some(p=>p.profile.id===profile.id)||!Number.isSafeInteger(priority)||priority<0||priority>1000000)return;setConfig(c=>({...c,profiles:[...c.profiles,{profile,priority}]}));setProfile(blank);};
 const addStrategy=()=>{if(!readRef(strategy)||config.strategies.some(r=>r.id===strategy.id))return;setConfig(c=>({...c,strategies:[...c.strategies,strategy]}));setStrategy(blank);};
 const changeBinding=(b:AIConfig['bindings'][number])=>setConfig(c=>({...c,bindings:[...c.bindings.filter(v=>v.capability!==b.capability),b]}));
 return <form className="managed-ai-form" onSubmit={e=>{e.preventDefault();if(locked)return;void action.run('儲存新的候選配置？不會直接啟用。',()=>api.saveConfig(original.revision,{profiles:config.profiles,strategies:config.strategies,bindings:config.bindings},defaultOnly,true),onSaved);}}>
 <h3>編輯 Draft r{original.revision}</h3><AIWriteReason enabled={enabled}/>
 <fieldset disabled={locked} className="managed-ai-form">
 <label className="checkbox-label"><input type="checkbox" checked={defaultOnly} onChange={e=>{setDefaultOnly(e.target.checked);if(e.target.checked)setConfig(c=>({...c,profiles:original.profiles,strategies:original.strategies}));}}/>僅修改 Defaults（保留候選 Profile / Strategy）</label>
 <h4>Candidate Profiles</h4>
 <ul className="operations-list">{config.profiles.map(p=><li key={p.profile.id}><div className="operations-toolbar"><strong>{refKey(p.profile)}</strong><label>Priority<input disabled={defaultOnly} type="number" min={0} max={1000000} value={p.priority} onChange={e=>setConfig(c=>({...c,profiles:c.profiles.map(x=>x.profile.id===p.profile.id?{...x,priority:Number(e.target.value)}:x)}))}/></label><button className="button" type="button" disabled={defaultOnly} onClick={()=>setConfig(c=>({...c,profiles:c.profiles.filter(x=>x.profile.id!==p.profile.id)}))}>移除候選</button></div></li>)}</ul>
 {!defaultOnly&&<><RevisionPicker api={api} kind="profiles" label="新增 Profile" value={profile} onChange={setProfile}/><label>Priority<input type="number" value={priority} min={0} max={1000000} onChange={e=>setPriority(Number(e.target.value))}/></label><button className="button" type="button" disabled={!readRef(profile)||config.profiles.some(p=>p.profile.id===profile.id)||config.profiles.length>=128} onClick={addProfile}>加入候選 Profile</button></>}
 <h4>Candidate Strategies</h4><ul className="operations-list">{config.strategies.map(s=><li key={s.id}><div className="operations-toolbar"><strong>{refKey(s)}</strong><button className="button" type="button" disabled={defaultOnly} onClick={()=>setConfig(c=>({...c,strategies:c.strategies.filter(x=>x.id!==s.id)}))}>移除候選</button></div></li>)}</ul>
 {!defaultOnly&&<><RevisionPicker api={api} kind="strategies" label="新增 Strategy" value={strategy} onChange={setStrategy}/><button className="button" type="button" disabled={!readRef(strategy)||config.strategies.some(s=>s.id===strategy.id)||config.strategies.length>=128} onClick={addStrategy}>加入候選 Strategy</button></>}
 <h4>Capability Defaults</h4><p>Profile 或 Strategy 必須精確指向候選配置。相容性、Priority 及 Auto First Eligible 的解析由後端執行。</p>
 {aiBindings.map(capability=>{
  const b:AIConfig['bindings'][number]=config.bindings.find(x=>x.capability===capability)??{capability,auto_first_eligible:false};
  return <details key={capability}><summary>{capability} · {b.default_profile?refKey(b.default_profile):b.default_strategy?refKey(b.default_strategy):b.auto_first_eligible?'Auto First Eligible':'未指定'}</summary><div className="managed-ai-form">
   <CandidateSelect label="Default Profile" refs={config.profiles.map(p=>p.profile)} value={b.default_profile} onChange={p=>changeBinding({capability,auto_first_eligible:b.auto_first_eligible,...(p?{default_profile:p}:{}),...(!p&&b.default_strategy?{default_strategy:b.default_strategy}:{})})}/>
   <CandidateSelect label="Default Strategy" refs={config.strategies} value={b.default_strategy} onChange={s=>changeBinding({capability,auto_first_eligible:b.auto_first_eligible,...(s?{default_strategy:s}:{}),...(!s&&b.default_profile?{default_profile:b.default_profile}:{})})}/>
   <label className="checkbox-label"><input type="checkbox" checked={b.auto_first_eligible} onChange={e=>changeBinding({...b,auto_first_eligible:e.target.checked})}/>Auto First Eligible</label>
  </div></details>;
 })}
 <button className="button" type="submit">儲存候選配置</button></fieldset>
 <button type="button" className="button" disabled={action.busy} onClick={onClose}>關閉編輯</button><AIActionResult action={action}/>
 </form>;
}
function ResolvePreview({api,revision,enabled}:{api:ManagedAIAPI;revision:number;enabled:boolean}){
 const [binding,setBinding]=useState<AIBinding>('vision'),[selection,setSelection]=useState<'default'|'profile'|'strategy'>('default'),[reference,setReference]=useState<AIRef>(blank);
 const action=useAIAction();
 return <AISection title="Resolve Preview"><p>僅顯示後端 Resolver 結果；不會實際推論，不會自動替換不相容的 Profile。</p>
 <form className="managed-ai-form" onSubmit={e=>{
  e.preventDefault();if(!enabled||action.busy||action.stale||revision<1||selection!=='default'&&!readRef(reference))return;
  const f=new FormData(e.currentTarget),requirement:ResolveInput['requirement']={capability:binding};
  for(const k of ['contract','space','scope','role'] as const){const v=String(f.get(k)??'').trim();if(v)requirement[k]=v;}
  void action.run('執行指定 Draft Revision 的離線 Resolver Preview？',()=>api.resolve({revision,requirement,requested:selection==='profile'?{profile:reference}:selection==='strategy'?{strategy:reference}:{}},true));
 }}>
 <fieldset disabled={!enabled||action.busy||action.stale||revision<1} className="managed-ai-form">
 <BindingField value={binding} onChange={setBinding}/><div className="managed-ai-grid"><label>Contract<input name="contract"/></label><label>Vector Space<input name="space"/></label><label>Scope<input name="scope"/></label><label>Role<select name="role"><option value="">未限定</option><option>query</option><option>document</option></select></label></div>
 <label>Requested selection<select value={selection} onChange={e=>setSelection(e.target.value as typeof selection)}><option value="default">Default / Auto First</option><option value="profile">Explicit Profile</option><option value="strategy">Explicit Strategy</option></select></label>
 {selection!=='default'&&<RefFields label="Requested Revision" value={reference} onChange={setReference}/>}
 <button type="submit" className="button">Resolve</button>
 </fieldset><AIWriteReason enabled={enabled&&revision>0}/><AIActionResult action={action}/>
 </form><p className="muted">目前 Resolution DTO 未回傳 Contract、Vector Space、Scope；上述欄位是要求條件，不是觀測到的結果。</p></AISection>;
}
export function BindingsPanel({api,enabled}:{api:ManagedAIAPI;enabled:boolean}){
 const state=useRequest(useCallback(async signal=>{
  const raw=await api.read('bindings',undefined,{signal});configFrom(raw);return raw;
 },[api]));
 const [editing,setEditing]=useState(false);
 return <><AISection title="Draft / Defaults & Bindings" refresh={()=>{setEditing(false);state.refresh();}}><AIRead state={state}>{data=><><AIFields data={data}/><AIWriteReason enabled={enabled}/><button className="button" type="button" disabled={!enabled} onClick={()=>setEditing(true)}>編輯配置</button>
 {editing&&<ConfigEditor key={String(data.revision)} api={api} original={configFrom(data)} enabled={enabled} onClose={()=>setEditing(false)} onSaved={()=>{setEditing(false);state.refresh();}}/>}</>}</AIRead></AISection>
 {state.phase==='success'&&<ResolvePreview key={String(state.data.revision)} api={api} revision={numValue(state.data.revision)} enabled={enabled}/>}</>;
}
function Changes({draft,active}:{draft:AIObject;active:AIObject}){
 const a=aiObject(active.configuration);
 if(!a)return <p>Active Release 不明。</p>;
 const differs=(['profiles','strategies','bindings'] as const).some(k=>JSON.stringify(draft[k])!==JSON.stringify(a[k]));
 return <><p>Draft r{String(draft.revision)} · Active r{String(a.revision)}；{differs?'候選與已發布內容有差異':'候選與已發布內容未見差異（Release Revision 可不同）'}</p>
 {(['profiles','strategies','bindings'] as const).map(k=>JSON.stringify(draft[k])!==JSON.stringify(a[k])?<details key={k}><summary>{k} 差異</summary><h4>Active</h4><AIFields data={{[k]:a[k]??null}}/><h4>Draft</h4><AIFields data={{[k]:draft[k]??null}}/></details>:null)}</>;
}
export function ConfigurationsPanel({api,enabled}:{api:ManagedAIAPI;enabled:boolean}){
 const draft=useRequest(useCallback(signal=>api.read('bindings',undefined,{signal}),[api]));
 const active=useRequest(useCallback(signal=>api.read('active',undefined,{signal}),[api]));
 const [cursor,setCursor]=useState<string|number|undefined>(),[rollback,setRollback]=useState<number|null>(null),[validated,setValidated]=useState<number|null>(null);
 const history=useRequest(useCallback(signal=>api.read('history',cursor,{signal}),[api,cursor]));
 const action=useAIAction();
 const draftRev=draft.phase==='success'?numValue(draft.data.revision,-1):-1;
 const activeRev=active.phase==='success'?numValue(aiObject(active.data.configuration)?.revision,-1):-1;
 const can=enabled&&draftRev>=0&&activeRev>=0&&!action.busy&&!action.stale;
 const refresh=()=>{action.reset();setValidated(null);setRollback(null);draft.refresh();active.refresh();history.refresh();};
 return <><Notice>靜態驗證通過、發布成功、Runtime Ready 與 Inference Verified 是不同狀態。Rollback 建立新 Active Release，不修改舊 Job。</Notice>
 <AISection title="Active Release" refresh={refresh}><AIRead state={active}>{data=><AIFields data={data}/>}</AIRead></AISection>
 <AISection title="Draft and Changes"><AIRead state={draft}>{data=><><AIFields data={data}/>{active.phase==='success'&&<Changes draft={data} active={active.data}/>}</>}</AIRead>
 <AIWriteReason enabled={can}/><div className="button-row">
 <button type="button" className="button" disabled={!can||draftRev<1} onClick={()=>void action.run('執行指定 Draft 的靜態驗證？',async()=>{const result=await api.validate(draftRev,true);setValidated(result.valid===true&&result.revision===draftRev?draftRev:null);return result;})}>Validate Draft</button>
 <button type="button" className="button" disabled={!can||draftRev<1||validated!==draftRev||draftRev===activeRev} onClick={()=>void action.run('將已驗證 Draft r'+draftRev+' 發布為新的 Active Release？',()=>api.publish('activate',draftRev,activeRev,true),()=>{setValidated(null);draft.refresh();active.refresh();history.refresh();})}>Activate</button>
 </div><p>Activate 需要目前 Draft 的靜態驗證結果與精確 Expected Active Revision。後端仍檢查 Runtime Gate。</p></AISection>
 <AISection title="Configuration History" refresh={history.refresh}><AIRead state={history}>{data=><AIPage data={data} cursor={cursor} setCursor={v=>{setCursor(v);setRollback(null);}} choose={row=><button type="button" className="button" disabled={!can||numValue(row.revision)<1||row.revision===activeRev} onClick={()=>setRollback(numValue(row.revision))}>選為 Rollback 來源 r{String(row.revision)}</button>}/>}</AIRead>
 <p>Rollback 來源：{rollback??'未選擇'}。目前 History DTO 未區分是否曾正式發布，後端會拒絕不合法的來源。</p>
 <button type="button" className="button" disabled={!can||rollback===null} onClick={()=>{if(rollback!==null)void action.run('由歷史 r'+rollback+' 建立新 Active Release？',()=>api.publish('rollback',rollback,activeRev,true),()=>{setRollback(null);setValidated(null);draft.refresh();active.refresh();history.refresh();});}}>Rollback</button>
 </AISection><AIActionResult action={action}/></>;
}
