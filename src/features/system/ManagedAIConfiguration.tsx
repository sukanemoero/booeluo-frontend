import { useCallback,useState } from 'react';
import { aiBindings,type AIConfig,type AIObject,type AIRef,type AIBinding } from '../../core/managed-ai.ts';
import { Badge, Notice } from '../../shared/ui/common.tsx';
import { ResourceRow, SummaryStrip } from '../../shared/ui/Information.tsx';
import { AIActionResult,AIFields,AIPage,AIRead,AISection,AIWriteReason,BindingField,RefFields,readRef,useAIAction, useAIRequest } from './managed-ai-ui.tsx';
import { RevisionPicker } from './ManagedAIResourceEditor.tsx';
import type { ManagedAIAPI,ResolveInput } from './managed-ai.ts';
import { activeVM, bindingLabel, configFrom, configurationChanges, configurationVM, refLabel } from './managed-ai-view-model.ts';
import { ReleaseSummary } from './ManagedAIObservations.tsx';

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
 <h4>候選 Profiles</h4>
 <ul className="operations-list">{config.profiles.map(p=><li key={p.profile.id}><div className="operations-toolbar"><strong>{refKey(p.profile)}</strong><label>Priority<input disabled={defaultOnly} type="number" min={0} max={1000000} value={p.priority} onChange={e=>setConfig(c=>({...c,profiles:c.profiles.map(x=>x.profile.id===p.profile.id?{...x,priority:Number(e.target.value)}:x)}))}/></label><button className="button" type="button" disabled={defaultOnly} onClick={()=>setConfig(c=>({...c,profiles:c.profiles.filter(x=>x.profile.id!==p.profile.id)}))}>移除候選</button></div></li>)}</ul>
 {!defaultOnly&&<><RevisionPicker api={api} kind="profiles" label="新增 Profile" value={profile} onChange={setProfile}/><label>Priority<input type="number" value={priority} min={0} max={1000000} onChange={e=>setPriority(Number(e.target.value))}/></label><button className="button" type="button" disabled={!readRef(profile)||config.profiles.some(p=>p.profile.id===profile.id)||config.profiles.length>=128} onClick={addProfile}>加入候選 Profile</button></>}
 <h4>候選 Strategies</h4><ul className="operations-list">{config.strategies.map(s=><li key={s.id}><div className="operations-toolbar"><strong>{refKey(s)}</strong><button className="button" type="button" disabled={defaultOnly} onClick={()=>setConfig(c=>({...c,strategies:c.strategies.filter(x=>x.id!==s.id)}))}>移除候選</button></div></li>)}</ul>
 {!defaultOnly&&<><RevisionPicker api={api} kind="strategies" label="新增 Strategy" value={strategy} onChange={setStrategy}/><button className="button" type="button" disabled={!readRef(strategy)||config.strategies.some(s=>s.id===strategy.id)||config.strategies.length>=128} onClick={addStrategy}>加入候選 Strategy</button></>}
 <h4>能力預設</h4><p>Profile 或 Strategy 必須精確指向候選配置。相容性、Priority 及 Auto First Eligible 的解析由後端執行。</p>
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
  const f=new FormData(e.currentTarget),contract=String(f.get('contract')??'').trim();if(!contract)return;
  const requirement:ResolveInput['requirement']={capability:binding,contract};
  for(const k of ['space','scope','role'] as const){const v=String(f.get(k)??'').trim();if(v)requirement[k]=v;}
  void action.run('執行指定 Draft Revision 的離線 Resolver Preview？',()=>api.resolve({revision,requirement,requested:selection==='profile'?{profile:reference}:selection==='strategy'?{strategy:reference}:{}},true));
 }}>
 <fieldset disabled={!enabled||action.busy||action.stale||revision<1} className="managed-ai-form">
 <BindingField value={binding} onChange={setBinding}/><div className="managed-ai-grid"><label>Contract（必要）<input name="contract" required/></label><label>Vector Space<input name="space"/></label><label>Scope<input name="scope"/></label><label>Role<select name="role"><option value="">未限定</option><option>query</option><option>document</option></select></label></div>
 <label>Requested selection<select value={selection} onChange={e=>setSelection(e.target.value as typeof selection)}><option value="default">Default / Auto First</option><option value="profile">Explicit Profile</option><option value="strategy">Explicit Strategy</option></select></label>
 {selection!=='default'&&<RefFields label="Requested Revision" value={reference} onChange={setReference}/>}
 <button type="submit" className="button">Resolve</button>
 </fieldset><AIWriteReason enabled={enabled&&revision>0}/><AIActionResult action={action}/>
 </form><p className="muted">目前 Resolution DTO 未回傳 Contract、Vector Space、Scope；上述欄位是要求條件，不是觀測到的結果。</p></AISection>;
}
function ConfigurationCounts({config}:{config:AIConfig}){
 return <SummaryStrip compact label="精確配置摘要" items={[
  {id:'revision',label:'Revision',value:'r'+config.revision},
  {id:'profiles',label:'候選 Profiles',value:config.profiles.length},
  {id:'strategies',label:'候選 Strategies',value:config.strategies.length},
  {id:'bindings',label:'Capability Bindings',value:config.bindings.length}
 ]}/>;
}
function ConfigurationContents({config}:{config:AIConfig}){
 return <>
 <h3>Capability Defaults</h3>
 <ul className="managed-ai-rows">{aiBindings.map(capability=>{
  const value=config.bindings.find(b=>b.capability===capability);
  return <li key={capability}><ResourceRow primary={capability} secondary={value?bindingLabel(value):'此配置沒有 Binding 回報'} status={<Badge tone={value?'neutral':'unknown'}>{value?'已配置規則':'未配置規則'}</Badge>}/></li>;
 })}</ul>
 <details><summary>候選 Profiles（{config.profiles.length}）</summary>{config.profiles.length?<ul className="managed-ai-rows">{config.profiles.map(p=><li key={p.profile.id}><ResourceRow primary={refLabel(p.profile)} status={<Badge>Priority {p.priority}</Badge>}/></li>)}</ul>:<p>無候選 Profile。</p>}</details>
 <details><summary>候選 Strategies（{config.strategies.length}）</summary>{config.strategies.length?<ul className="managed-ai-rows">{config.strategies.map(r=><li key={r.id}><ResourceRow primary={refLabel(r)}/></li>)}</ul>:<p>無候選 Strategy。</p>}</details>
 </>;
}
export function BindingsPanel({api,enabled}:{api:ManagedAIAPI;enabled:boolean}){
 const state=useAIRequest(useCallback(async signal=>{
  const raw=await api.read('bindings',undefined,{signal});configFrom(raw);return raw;
 },[api]));
 const [editing,setEditing]=useState(false);
 const config=state.phase==='success'?configurationVM(state.data):null;
 return <><AISection title="Draft／預設與綁定" refresh={()=>{setEditing(false);state.refresh();}}><AIRead state={state}>{data=>{
  const value=configFrom(data);
  return <><ConfigurationCounts config={value}/><AIWriteReason enabled={enabled}/><button className="button" type="button" disabled={!enabled||editing} onClick={()=>setEditing(true)}>編輯配置</button>
   {editing?<ConfigEditor key={String(data.revision)} api={api} original={value} enabled={enabled} onClose={()=>setEditing(false)} onSaved={()=>{setEditing(false);state.refresh();}}/>:<ConfigurationContents config={value}/>}
   <AIFields data={data}/>
  </>;
 }}</AIRead></AISection>
 {config&&<ResolvePreview key={String(config.revision)} api={api} revision={config.revision} enabled={enabled}/>}</>;
}
function Changes({draft,active}:{draft:AIObject;active:AIObject}){
 const observed=activeVM(active),a=observed.configuration,d=configurationVM(draft);
 if(!a||!d||observed.draftRevision!==d.revision)return <p>精確配置差異未確認，兩次回報的 Draft Revision 可能不同；請重新讀取。</p>;
 const changes=configurationChanges(a,d);
 return <><p>Draft r{d.revision} · {a.revision===0?'尚未發布 Active Release':'Active r'+a.revision}。{changes.length?changes.length+' 項候選內容差異。':'候選與已發布內容未見差異（Release Revision 可不同）。'}</p>
 {changes.length>0&&<div className="managed-ai-table-scroll" role="region" tabIndex={0} aria-label="精確配置差異（可水平捲動）"><table className="managed-ai-table"><thead><tr><th scope="col">資源 / 變更</th><th scope="col">Active</th><th scope="col">Draft</th></tr></thead><tbody>{changes.map(c=><tr key={c.group+':'+c.id}><th scope="row">{c.group} · {c.id}<div><Badge tone={c.before===null?'good':c.after===null?'warning':'active'}>{c.before===null?'新增':c.after===null?'移除':'變更'}</Badge></div></th><td>{c.before??'無此項目'}</td><td>{c.after??'無此項目'}</td></tr>)}</tbody></table></div>}
 </>;
}
export function ConfigurationsPanel({api,enabled}:{api:ManagedAIAPI;enabled:boolean}){
 const draft=useAIRequest(useCallback(signal=>api.read('bindings',undefined,{signal}),[api]));
 const active=useAIRequest(useCallback(signal=>api.read('active',undefined,{signal}),[api]));
 const [cursor,setCursor]=useState<string|number|undefined>(),[rollback,setRollback]=useState<number|null>(null),[validated,setValidated]=useState<number|null>(null);
 const history=useAIRequest(useCallback(signal=>api.read('history',cursor,{signal}),[api,cursor]));
 const action=useAIAction();
 const draftConfig=draft.phase==='success'?configurationVM(draft.data):null;
 const activeObservation=active.phase==='success'?activeVM(active.data):null;
 const activeConfig=activeObservation?.configuration??null;
 const draftRev=draftConfig?.revision??-1;
 const activeRev=activeConfig?.revision??-1;
 const consistent=activeObservation!==null&&activeObservation.draftRevision===draftRev;
 const can=enabled&&draftRev>=0&&activeRev>=0&&consistent&&!action.busy&&!action.stale;
 const refresh=()=>{action.reset();setValidated(null);setRollback(null);draft.refresh();active.refresh();history.refresh();};
 return <><Notice>靜態驗證通過、發布成功、Runtime Ready 與 Inference Verified 是不同狀態。Rollback 建立新 Active Release，不修改舊 Job。</Notice>
 <AISection title="Active Release" refresh={refresh}><AIRead state={active}>{data=><><ReleaseSummary data={data}/>{activeConfig&&activeConfig.revision>0&&<details><summary>已發布的精確配置</summary><ConfigurationContents config={activeConfig}/></details>}<AIFields data={data}/></>}</AIRead></AISection>
 <AISection title="Draft 與變更"><AIRead state={draft}>{data=><>{draftConfig?<><ConfigurationCounts config={draftConfig}/>{active.phase==='success'&&<Changes draft={data} active={active.data}/>}<details><summary>候選精確配置</summary><ConfigurationContents config={draftConfig}/></details></>:<p>配置內容不完整，管理操作已停用。</p>}<AIFields data={data}/></>}</AIRead>
 <AIWriteReason enabled={can}/>{active.phase==='success'&&draft.phase==='success'&&!consistent&&<p className="muted">Active 與 Draft 回報不一致，發布及 Rollback 已停用；請重新讀取。</p>}<div className="button-row">
 <button type="button" className="button" disabled={!can||draftRev<1} onClick={()=>void action.run('執行指定 Draft 的靜態驗證？',async()=>{const result=await api.validate(draftRev,true);setValidated(result.valid===true&&result.revision===draftRev?draftRev:null);return result;})}>驗證 Draft</button>
 <button type="button" className="button" disabled={!can||draftRev<1||validated!==draftRev||draftRev===activeRev} onClick={()=>void action.run('將已驗證 Draft r'+draftRev+' 發布為新的 Active Release？',()=>api.publish('activate',draftRev,activeRev,true),()=>{setValidated(null);draft.refresh();active.refresh();history.refresh();})}>發布 Active Release</button>
 </div><p role="status">{validated!==null&&validated===draftRev?'Draft r'+validated+' 靜態驗證通過。':'尚未取得目前 Draft 的靜態驗證結果。'} 發布需要精確 Expected Active Revision；後端仍檢查 Runtime Gate。</p>
 {draftRev>0&&draftRev===activeRev&&<p className="muted">此 Revision 已是 Active Release，不需要重新發布。</p>}
 </AISection>
 <AISection title="配置歷史與 Rollback" refresh={()=>{setRollback(null);history.refresh();}}><AIRead state={history}>{data=><AIPage data={data} cursor={cursor} setCursor={v=>{setCursor(v);setRollback(null);}} summary={row=>{
  const config=configurationVM(row);
  return config?<>r{config.revision} · {config.profiles.length} Profiles · {config.strategies.length} Strategies · {config.bindings.length} Bindings{config.revision===activeRev&&<Badge tone="active">目前 Active</Badge>}</>:<>配置紀錄不完整</>;
 }} choose={row=>{
  const config=configurationVM(row);
  return <button type="button" className="button" aria-pressed={!!config&&rollback===config.revision} disabled={!can||!config||config.revision<1||config.revision===activeRev} onClick={()=>{if(config)setRollback(config.revision);}}>選為 Rollback 來源</button>;
 }}/>}</AIRead>
 <p>Rollback 來源：{rollback??'未選擇'}。目前 History DTO 未區分是否曾正式發布，後端會拒絕不合法的來源。</p>
 <button type="button" className="button" disabled={!can||rollback===null||history.phase!=='success'} onClick={()=>{if(rollback!==null)void action.run('由歷史 r'+rollback+' 建立新 Active Release？',()=>api.publish('rollback',rollback,activeRev,true),()=>{setRollback(null);setValidated(null);draft.refresh();active.refresh();history.refresh();});}}>Rollback</button>
 </AISection><AIActionResult action={action}/></>;
}
