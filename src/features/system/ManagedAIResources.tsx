import { useCallback, useEffect, useRef, useState } from 'react';
import { aiItems, aiObject, type AIKind, type AIObject, type AIRef } from '../../core/managed-ai.ts';
import { Badge, Notice } from '../../shared/ui/common.tsx';
import { ResourceRow, WrappingTabs } from '../../shared/ui/Information.tsx';
import { AICopy, AIActionResult, AIFields, AIPage, AIProperties, AIRead, AISection, AIWriteReason, textValue, useAIAction, useAIRequest } from './managed-ai-ui.tsx';
import { display, exactRef, kindLabels, observedBool, observedCount, observedText, refLabel, resourceVM, yesNo, type ResourceVM } from './managed-ai-view-model.ts';
import { ResourceEditor } from './ManagedAIResourceEditor.tsx';
import { TestForm } from './ManagedAITesting.tsx';
import type { ManagedAIAPI } from './managed-ai.ts';

type Section='head'|'revisions'|'dependencies'|'credential'|'test';
const sectionLabels:Record<Section,string>={head:'定義與設定',revisions:'歷史版本',dependencies:'依賴與刪除',credential:'憑證',test:'測試'};
function sameRef(a:AIRef|null,b:AIRef):boolean{return a?.id===b.id&&a.revision===b.revision;}
function CredentialSummary({api,resource}:{api:ManagedAIAPI;resource:AIRef}){
 const state=useAIRequest(useCallback(signal=>api.inspect('connections',resource.id,'credential',resource.revision,undefined,{signal}),[api,resource.id,resource.revision]));
 return <div className="managed-ai-subsection"><div className="operations-toolbar"><h3>憑證摘要</h3><button type="button" className="button" onClick={state.refresh}>重新讀取</button></div>
 <AIRead state={state}>{data=>sameRef(exactRef(data.connection),resource)?<ResourceRow primary={data.revoked===true?'已撤銷':data.configured===true?'已配置':data.configured===false?'未配置':'未確認'} secondary={'Credential Generation '+display(observedCount(data.generation))} status={<Badge tone={data.revoked===true?'warning':data.configured===true?'good':'neutral'}>僅中繼資料</Badge>}/>:<p>憑證回應與選取版本不符。</p>}</AIRead>
 </div>;
}
function CredentialPanel({api,resource,enabled,auth}:{api:ManagedAIAPI;resource:AIRef;enabled:boolean;auth:string}){
 const state=useAIRequest(useCallback(signal=>api.inspect('connections',resource.id,'credential',resource.revision,undefined,{signal}),[api,resource.id,resource.revision]));
 const action=useAIAction();
 const generation=state.phase==='success'?observedCount(state.data.generation):null;
 const writable=enabled&&generation!==null&&!action.busy&&!action.stale&&state.phase==='success'&&sameRef(exactRef(state.data.connection),resource)&&typeof state.data.configured==='boolean'&&typeof state.data.revoked==='boolean';
 const canSet=writable&&auth==='api_key';
 return <AISection title="憑證狀態" refresh={()=>{action.reset();state.refresh();}}>
 <Notice>憑證綁定精確 Connection Revision。已保存的 API Key 不可讀取；替換只變更該版本的 generation。</Notice>
 <AIRead state={state}>{data=><>
  <ResourceRow primary={refLabel(exactRef(data.connection))} status={<Badge tone={data.revoked===true?'warning':data.configured===true?'good':data.configured===false?'neutral':'unknown'}>{data.revoked===true?'已撤銷':data.configured===true?'已配置':data.configured===false?'未配置':'未確認'}</Badge>}/>
  <AIProperties items={[
   ['Credential Generation',display(observedCount(data.generation))],['已配置',yesNo(observedBool(data.configured))],['已撤銷',yesNo(observedBool(data.revoked))],['更新時間',display(observedText(data.updated_at))]
  ]}/><AIFields data={data}/>
 </>}</AIRead><AIWriteReason enabled={writable}/>
 <form className="managed-ai-form" autoComplete="off" onSubmit={e=>{
  e.preventDefault();if(!canSet||generation===null)return;
  const form=e.currentTarget;const field=form.elements.namedItem('credential') as HTMLInputElement|null;
  if(!field)return;const key=field.value;field.value='';
  if(!key)return;
  void action.run('設定或替換此 Connection Revision 的憑證？',()=>api.setCredential(resource,generation,key,true),state.refresh);
 }}>
 <label>新的 API Key<input type="password" name="credential" autoComplete="new-password" spellCheck={false} maxLength={4096} disabled={!canSet} required/></label>
 {auth!=='api_key'&&<p className="muted">此 Connection 未配置 API Key 認證，不能設定憑證。</p>}
 <div className="button-row"><button type="submit" className="button" disabled={!canSet}>設定 / 替換</button><button type="button" className="button" disabled={!writable||generation===null||generation<1||state.data?.configured!==true||state.data?.revoked===true} onClick={()=>{if(generation!==null)void action.run('撤銷此版本憑證？使用它的工作可能受阻。',()=>api.revokeCredential(resource,generation,true),state.refresh);}}>撤銷憑證</button></div>
 </form><AIActionResult action={action}/>
 </AISection>;
}
function RevisionHistory({api,kind,resource,onChoose}:{api:ManagedAIAPI;kind:AIKind;resource:AIRef;onChoose:(rev:AIRef)=>void}){
 const [cursor,setCursor]=useState<string|number|undefined>();
 const state=useAIRequest(useCallback(signal=>api.inspect(kind,resource.id,'revisions',undefined,typeof cursor==='number'?cursor:undefined,{signal}),[api,kind,resource.id,cursor]));
 return <AISection title="版本紀錄" refresh={state.refresh}><AIRead state={state}>{data=><AIPage data={data} cursor={cursor} setCursor={setCursor} summary={row=>{
  const vm=resourceVM(kind,row);
  return vm&&vm.ref.id===resource.id?<>{refLabel(vm.ref)}<span className="muted"> · {display(vm.updatedAt)}</span></>:<>版本資料不完整</>;
 }} choose={row=>{
  const vm=resourceVM(kind,row);
  return <button className="button" type="button" disabled={!vm||vm.ref.id!==resource.id} onClick={()=>{if(vm&&vm.ref.id===resource.id)onChoose(vm.ref);}}>查看版本</button>;
 }}/>}</AIRead></AISection>;
}
function Dependencies({api,kind,resource,enabled,onRemoved}:{api:ManagedAIAPI;kind:AIKind;resource:AIRef;enabled:boolean;onRemoved:()=>void}){
 const state=useAIRequest(useCallback(signal=>api.inspect(kind,resource.id,'dependencies',undefined,undefined,{signal}),[api,kind,resource.id]));
 const action=useAIAction();
 return <AISection title="依賴檢查" refresh={()=>{action.reset();state.refresh();}}><AIRead state={state}>{data=><>
 <AIProperties items={[
  ['目前 Head Revision',display(observedCount(data.head_revision))],['被引用',yesNo(observedBool(data.referenced))],['已註冊',yesNo(observedBool(data.registered))],['憑證已配置',yesNo(observedBool(data.credential_configured))],['後端允許刪除',yesNo(observedBool(data.deletable))]
 ]}/>
 <h3>引用資源</h3>
 {aiItems(data.references).length?<ul className="managed-ai-rows">{aiItems(data.references).map((r,i)=><li key={i}><ResourceRow primary={refLabel(exactRef(r.ref))} secondary={display(observedText(r.kind))}/></li>)}</ul>:<p>{Array.isArray(data.references)?'沒有回報引用。':'未回報引用資料。'}</p>}
 {data.truncated===true&&<p>後端回報依賴清單已截斷。</p>}
 <button type="button" className="button" disabled={!enabled||data.deletable!==true||data.head_revision!==resource.revision||action.busy||action.stale} onClick={()=>void action.run('移除此未被依賴的草稿？歷史版本仍保留，ID 不可重用。',()=>api.remove(kind,resource,true),onRemoved)}>刪除草稿</button>
 {data.deletable!==true&&<p className="muted">後端尚未確認此草稿可以刪除。</p>}{data.head_revision!==resource.revision&&<p>你正在檢視歷史版本，不能刪除。</p>}
 <AIFields data={data}/>
 </>}</AIRead><AIActionResult action={action}/></AISection>;
}
function ResourceTest({api,kind,resource,enabled}:{api:ManagedAIAPI;kind:AIKind;resource:AIRef;enabled:boolean}){
 const support=useAIRequest(useCallback(signal=>api.read('tests',undefined,{signal}),[api]));
 return <AISection title="指定資源測試" refresh={support.refresh}><TestForm api={api} initialKind={kind} initialRef={resource} enabled={enabled&&support.phase==='success'}/>{support.phase==='error'&&<p>測試 API 無法使用；操作已停用。</p>}<p>已受理的測試可在測試中心查閱與取消。</p></AISection>;
}
function ResourceDefinition({vm,data}:{vm:ResourceVM;data:AIObject}){
 return <>
 <AIProperties items={vm.fields.map(([label,value])=>[label,typeof value==='string'&&['資源 ID','Model ID','上游模型版本','設定端點','向量空間','Primary Profile','模型（精確版本）','連線'].includes(label)?<AICopy label={label} value={value}/>:display(value)] as const)}/>
 <AIFields data={data}/>
 </>;
}
function ResourceDetail({api,kind,data,vm,headRef,enabled,onChoose,onChanged,onRemoved}:{api:ManagedAIAPI;kind:AIKind;data:AIObject;vm:ResourceVM;headRef:AIRef|null;enabled:boolean;onChoose:(ref:AIRef)=>void;onChanged:()=>void;onRemoved:()=>void}){
 const [section,setSection]=useState<Section>('head'),[editing,setEditing]=useState(false);
 const resource=vm.ref;
 const latest=sameRef(headRef,resource);
 const writable=enabled&&headRef!==null;
 const sections:Section[]=kind==='connections'?['head','credential','revisions','dependencies','test']:['head','revisions','dependencies','test'];
 return <>
 <ResourceRow primary={vm.title} secondary={vm.summary} status={<Badge tone={latest?'active':'neutral'}>{latest?'目前草稿 Head':'歷史版本'} · r{resource.revision}</Badge>}/>
 <WrappingTabs<Section> label="資源詳情" items={sections.map(id=>({id,label:sectionLabels[id]}))} selected={section} onSelect={s=>{if(s!==section){setSection(s);setEditing(false);}}}/>
 <p className="muted">目前 Head：{display(headRef?.revision)} · 檢視：r{resource.revision}</p>
 {section==='revisions'?<RevisionHistory api={api} kind={kind} resource={resource} onChoose={onChoose}/>:section==='dependencies'?<Dependencies api={api} kind={kind} resource={resource} enabled={writable&&latest} onRemoved={onRemoved}/>:section==='credential'?<CredentialPanel key={resource.revision} api={api} resource={resource} enabled={writable} auth={textValue(aiObject(aiObject(data.definition)?.connection)?.auth)}/>:section==='test'?<ResourceTest key={resource.revision} api={api} kind={kind} resource={resource} enabled={writable}/>:<>
 <div className="button-row"><button type="button" className="button" disabled={!writable||!latest||editing} onClick={()=>setEditing(true)}>編輯新版本</button></div>
 <AIWriteReason enabled={writable}/>
 {!latest&&<p>歷史版本定義唯讀，不會覆寫。</p>}
 {kind==='connections'&&<p className="muted">選擇「憑證」可查閱此精確版本的 Credential Generation 與配置狀態，不會載入 API Key。</p>}
 {editing&&latest?<ResourceEditor key={String(data.revision)} api={api} kind={kind} draft={data} enabled={writable} onClose={()=>setEditing(false)} onSaved={()=>{setEditing(false);onChanged();}}/>:<><ResourceDefinition vm={vm} data={data}/>{kind==='connections'&&<CredentialSummary api={api} resource={resource}/>}</>}
 </>}
 </>;
}
function HistoricalResource({api,kind,selected,headRef,enabled,onChoose,onChanged,onRemoved}:{api:ManagedAIAPI;kind:AIKind;selected:AIRef;headRef:AIRef|null;enabled:boolean;onChoose:(ref:AIRef)=>void;onChanged:()=>void;onRemoved:()=>void}){
 const version=useAIRequest(useCallback(signal=>api.inspect(kind,selected.id,'head',selected.revision,undefined,{signal}),[api,kind,selected.id,selected.revision]));
 return <AIRead state={version}>{data=>{
  const vm=resourceVM(kind,data);
  return vm&&sameRef(vm.ref,selected)?<ResourceDetail key={vm.ref.revision} api={api} kind={kind} data={data} vm={vm} headRef={headRef} enabled={enabled} onChoose={onChoose} onChanged={()=>{version.refresh();onChanged();}} onRemoved={onRemoved}/>:<Notice>回應與指定的資源或版本不符，管理操作已停用。</Notice>;
 }}</AIRead>;
}
function ResourceInspector({api,kind,id,enabled,onChanged,onRemoved,onClose}:{api:ManagedAIAPI;kind:AIKind;id:string;enabled:boolean;onChanged:()=>void;onRemoved:()=>void;onClose:()=>void}){
 const [selected,setSelected]=useState<AIRef|null>(null),[refreshKey,setRefreshKey]=useState(0);
 const heading=useRef<HTMLHeadingElement>(null);
 const head=useAIRequest(useCallback(signal=>api.inspect(kind,id,'head',undefined,undefined,{signal}),[api,kind,id]));
 const headVM=head.phase==='success'?resourceVM(kind,head.data):null;
 const headRef=headVM?.ref.id===id?headVM.ref:null;
 useEffect(()=>{heading.current?.focus();},[id,selected?.revision]);
 const refresh=()=>{head.refresh();setRefreshKey(k=>k+1);};
 const changed=()=>{refresh();onChanged();};
 const choose=(ref:AIRef)=>{if(ref.id===id)setSelected(ref);};
 return <AISection title="資源詳情" refresh={refresh}>
 <div className="operations-toolbar"><h3 className="managed-ai-detail-heading" tabIndex={-1} ref={heading}>{id}</h3><button type="button" className="button" onClick={onClose}>關閉詳情</button></div>
 {selected&&<button type="button" className="button" onClick={()=>setSelected(null)}>回到最新版本</button>}
 {selected?<HistoricalResource key={selected.revision+':'+refreshKey} api={api} kind={kind} selected={selected} headRef={headRef} enabled={enabled&&headRef!==null} onChoose={choose} onChanged={changed} onRemoved={onRemoved}/>:<AIRead state={head}>{data=>{
  const vm=resourceVM(kind,data);
  return vm&&vm.ref.id===id?<ResourceDetail key={vm.ref.revision+':'+refreshKey} api={api} kind={kind} data={data} vm={vm} headRef={headRef} enabled={enabled} onChoose={choose} onChanged={changed} onRemoved={onRemoved}/>:<Notice>資源定義不完整或識別不符，管理操作已停用。</Notice>;
 }}</AIRead>}
 </AISection>;
}
function CreatePanel({api,kind,seed,enabled,onClose,onSaved}:{api:ManagedAIAPI;kind:AIKind;seed:AIObject|null;enabled:boolean;onClose:()=>void;onSaved:()=>void}){
 const heading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{heading.current?.focus();},[]);
 return <AISection title="建立資源"><h3 className="managed-ai-detail-heading" tabIndex={-1} ref={heading}>新{kindLabels[kind]}草稿</h3><ResourceEditor api={api} kind={kind} {...(seed?{seed}:{})} enabled={enabled} onClose={onClose} onSaved={onSaved}/></AISection>;
}
export function ResourcePanel({api,kind,enabled,seed,onSeedUsed}:{api:ManagedAIAPI;kind:AIKind;enabled:boolean;seed:AIObject|null;onSeedUsed:()=>void}){
 const [cursor,setCursor]=useState<string|undefined>(),[query,setQuery]=useState(''),[selected,setSelected]=useState<string|null>(null),[creating,setCreating]=useState(!!seed);
 const origin=useRef<HTMLButtonElement|null>(null),createButton=useRef<HTMLButtonElement>(null);
 const listHeading=useRef<HTMLParagraphElement>(null),restoreFocus=useRef(false);
 const state=useAIRequest(useCallback(signal=>api.list(kind,cursor,{signal}),[api,kind,cursor]));
 const writable=enabled&&state.phase==='success';
 useEffect(()=>{
  if(creating||selected||!restoreFocus.current)return;
  restoreFocus.current=false;
  const source=origin.current;
  if(source?.isConnected&&!source.disabled)source.focus();
  else if(createButton.current&&!createButton.current.disabled)createButton.current.focus();
  else listHeading.current?.focus();
 },[creating,selected]);
 const close=()=>{restoreFocus.current=creating||selected!==null;setCreating(false);setSelected(null);onSeedUsed();};
 const selectPage=(next:string|undefined)=>{setCursor(next);close();};
 return <div className={'managed-ai-split'+(creating||selected?' has-detail':'')}>
 <AISection title={kindLabels[kind]+'清單'} refresh={state.refresh}>
 <AIWriteReason enabled={writable}/>
 <p tabIndex={-1} ref={listHeading} className="muted managed-ai-detail-heading">草稿資源 · 選取項目檢視精確版本</p>
 <div className="operations-toolbar"><label>搜尋目前頁面<input type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label><button ref={createButton} className="button" type="button" disabled={!writable||creating} onClick={e=>{origin.current=e.currentTarget;setSelected(null);setCreating(true);}}>建立資源</button></div>
 <AIRead state={state}>{data=>{
 const rows=aiItems(data.items).map(raw=>({raw,vm:resourceVM(kind,raw)}));
 const needle=query.trim().toLowerCase();
 const visible=rows.filter(({vm,raw})=>!needle||(vm?[vm.title,vm.summary,...vm.fields.map(([,v])=>display(v))].join(' '):textValue(raw.id)).toLowerCase().includes(needle));
 return <>
 <p className="muted">目前頁面 {rows.length} 筆 · 符合搜尋 {visible.length} 筆；清單是草稿 Head，不代表已發布或已驗證推論。</p>
 {visible.length?<ul className="managed-ai-rows">{visible.map(({raw,vm},i)=><li key={String(raw.id??i)+':'+i}>
  <ResourceRow primary={vm?.title??'資源資料不完整'} secondary={vm?.summary??textValue(raw.id,'識別未確認')} status={<Badge tone={vm?'neutral':'unknown'}>{vm?'r'+vm.ref.revision:'未確認'}</Badge>} actions={<button className="button" type="button" aria-pressed={!!vm&&selected===vm.ref.id} disabled={!vm} onClick={e=>{if(!vm)return;origin.current=e.currentTarget;setCreating(false);onSeedUsed();setSelected(vm.ref.id);}}>查看詳情</button>}/>
 </li>)}</ul>:<p>{rows.length?'沒有符合目前搜尋的資源。':'目前沒有資源。'}</p>}
 <div className="button-row"><button className="button" type="button" disabled={!cursor} onClick={()=>selectPage(undefined)}>第一頁</button><button className="button" type="button" disabled={typeof data.next_after!=='string'||!data.next_after} onClick={()=>selectPage(textValue(data.next_after))}>下一頁</button></div>
 </>;
 }}</AIRead>
 </AISection>
 {creating&&<CreatePanel api={api} kind={kind} seed={seed} enabled={writable} onClose={close} onSaved={()=>{close();state.refresh();}}/>}
 {selected&&<ResourceInspector key={selected} api={api} kind={kind} id={selected} enabled={writable} onChanged={state.refresh} onRemoved={()=>{close();state.refresh();}} onClose={close}/>}
 </div>;
}
