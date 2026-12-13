import { useCallback,useState } from 'react';
import { aiItems,aiObject,type AIKind,type AIObject,type AIRef } from '../../core/managed-ai.ts';
import { useRequest } from '../../shared/use-request.ts';
import { Badge,Notice } from '../../shared/ui/common.tsx';
import { AIActionResult,AIFields,AIPage,AIRead,AISection,AIWriteReason,numValue,readRef,textValue,useAIAction } from './managed-ai-ui.tsx';
import { ResourceEditor } from './ManagedAIResourceEditor.tsx';
import { TestForm } from './ManagedAITesting.tsx';
import type { ManagedAIAPI } from './managed-ai.ts';
type Section='head'|'revisions'|'dependencies'|'credential'|'test';
function CredentialPanel({api,resource,enabled,auth}:{api:ManagedAIAPI;resource:AIRef;enabled:boolean;auth:string}){
 const state=useRequest(useCallback(signal=>api.inspect('connections',resource.id,'credential',resource.revision,undefined,{signal}),[api,resource.id,resource.revision]));
 const action=useAIAction();
 const generation=state.phase==='success'?numValue(state.data.generation,-1):-1;
 const writable=enabled&&generation>=0&&!action.busy&&!action.stale&&state.phase==='success';
 const canSet=writable&&auth==='api_key';
 return <AISection title="Credential Status" refresh={()=>{action.reset();state.refresh();}}>
 <Notice>Credential 綁定精確 Connection Revision。已保存的 API Key 不可讀取；替換只變更該版本的 generation。</Notice>
 <AIRead state={state}>{data=><AIFields data={data}/>}</AIRead><AIWriteReason enabled={writable}/>
 <form className="managed-ai-form" autoComplete="off" onSubmit={e=>{
  e.preventDefault();if(!canSet)return;
  const form=e.currentTarget;const field=form.elements.namedItem('credential') as HTMLInputElement|null;
  if(!field)return;const key=field.value;field.value='';
  if(!key)return;
  void action.run('設定或替換此 Connection Revision 的憑證？',()=>api.setCredential(resource,generation,key,true),state.refresh);
 }}>
 <label>New API Key<input type="password" name="credential" autoComplete="new-password" spellCheck={false} maxLength={4096} disabled={!canSet} required/></label>
 {auth!=='api_key'&&<p className="muted">此 Connection 未配置 API Key 認證，不能設定憑證。</p>}
 <div className="button-row"><button type="submit" className="button" disabled={!canSet}>設定 / 替換</button><button type="button" className="button" disabled={!writable||generation<1||state.data?.configured!==true||state.data?.revoked===true} onClick={()=>void action.run('撤銷此版本憑證？使用它的工作可能受阻。',()=>api.revokeCredential(resource,generation,true),state.refresh)}>撤銷憑證</button></div>
 </form><AIActionResult action={action}/>
 </AISection>;
}
function RevisionHistory({api,kind,resource,onChoose}:{api:ManagedAIAPI;kind:AIKind;resource:AIRef;onChoose:(rev:AIRef)=>void}){
 const [cursor,setCursor]=useState<string|number|undefined>();
 const state=useRequest(useCallback(signal=>api.inspect(kind,resource.id,'revisions',undefined,typeof cursor==='number'?cursor:undefined,{signal}),[api,kind,resource.id,cursor]));
 return <AISection title="Revision History" refresh={state.refresh}><AIRead state={state}>{data=><AIPage data={data} cursor={cursor} setCursor={setCursor} choose={row=><button className="button" type="button" disabled={!readRef(row)} onClick={()=>{const ref=readRef(row);if(ref)onChoose(ref);}}>查看 r{String(row.revision)}</button>}/>}</AIRead></AISection>;
}
function Dependencies({api,kind,resource,enabled,onRemoved}:{api:ManagedAIAPI;kind:AIKind;resource:AIRef;enabled:boolean;onRemoved:()=>void}){
 const state=useRequest(useCallback(signal=>api.inspect(kind,resource.id,'dependencies',undefined,undefined,{signal}),[api,kind,resource.id]));
 const action=useAIAction();
 return <AISection title="Dependency Inspection" refresh={()=>{action.reset();state.refresh();}}><AIRead state={state}>{data=><><AIFields data={data}/>{data.truncated===true&&<p>後端回報依賴清單已截斷。</p>}
 <button type="button" className="button" disabled={!enabled||data.deletable!==true||data.head_revision!==resource.revision||action.busy||action.stale} onClick={()=>void action.run('移除此未被依賴的草稿？歷史版本仍保留，ID 不可重用。',()=>api.remove(kind,resource,true),onRemoved)}>刪除草稿</button>
 {data.deletable!==true&&<p className="muted">後端尚未確認此草稿可以刪除。</p>}{data.head_revision!==resource.revision&&<p>你正在檢視歷史版本，不能刪除。</p>}</>}</AIRead><AIActionResult action={action}/></AISection>;
}
function ResourceTest({api,kind,resource,enabled}:{api:ManagedAIAPI;kind:AIKind;resource:AIRef;enabled:boolean}){
 const support=useRequest(useCallback(signal=>api.read('tests',undefined,{signal}),[api]));
 return <AISection title="Resource Test" refresh={support.refresh}><TestForm api={api} initialKind={kind} initialRef={resource} enabled={enabled&&support.phase==='success'}/>{support.phase==='error'&&<p>測試 API 無法使用；操作已停用。</p>}<p>已受理的測試可在 Testing Center 查閱與取消。</p></AISection>;
}
function ResourceInspector({api,kind,id,enabled,onChanged,onRemoved}:{api:ManagedAIAPI;kind:AIKind;id:string;enabled:boolean;onChanged:()=>void;onRemoved:()=>void}){
 const [section,setSection]=useState<Section>('head'),[selected,setSelected]=useState<AIRef|null>(null),[editing,setEditing]=useState(false);
 const head=useRequest(useCallback(signal=>api.inspect(kind,id,'head',undefined,undefined,{signal}),[api,kind,id]));
 const version=useRequest(useCallback(signal=>api.inspect(kind,id,'head',selected?.revision,undefined,{signal}),[api,kind,id,selected?.revision]));
 const headRef=head.phase==='success'?readRef(head.data):null;
 const resource=selected??headRef;
 const writable=enabled&&head.phase==='success'&&version.phase==='success'&&!!resource&&version.data.revision===resource.revision;
 const latest=resource?.revision===headRef?.revision;
 const refresh=()=>{head.refresh();version.refresh();setEditing(false);};
 return <AISection title={id} refresh={refresh}>
 <div className="operations-tabs" aria-label="資源詳情">{(['head','revisions','dependencies',...(kind==='connections'?['credential']:[]),'test'] as Section[]).map(s=><button key={s} type="button" aria-pressed={section===s} onClick={()=>{setSection(s);setEditing(false);}}>{s}</button>)}</div>
 <p>最新 Revision：{headRef?.revision??'未確認'} · 檢視：{resource?.revision??'未確認'}</p>
 {selected&&<button type="button" className="button" onClick={()=>{setSelected(null);setEditing(false);}}>回到最新版本</button>}
 {resource&&section==='revisions'?<RevisionHistory api={api} kind={kind} resource={resource} onChoose={ref=>{setSelected(ref);setSection('head');}}/>:resource&&section==='dependencies'?<Dependencies api={api} kind={kind} resource={resource} enabled={writable&&latest} onRemoved={onRemoved}/>:resource&&section==='credential'?<CredentialPanel key={resource.revision} api={api} resource={resource} enabled={writable} auth={version.phase==='success'?textValue(aiObject(aiObject(version.data.definition)?.connection)?.auth):''}/>:resource&&section==='test'?<ResourceTest key={resource.revision} api={api} kind={kind} resource={resource} enabled={writable}/>:<AIRead state={version}>{data=><><AIFields data={data}/><AIWriteReason enabled={writable}/><button type="button" className="button" disabled={!writable||!latest} onClick={()=>setEditing(true)}>編輯新 Revision</button>{!latest&&<p>歷史版本唯讀，不會覆寫。</p>}{editing&&latest&&<ResourceEditor key={String(data.revision)} api={api} kind={kind} draft={data} enabled={writable} onClose={()=>setEditing(false)} onSaved={()=>{refresh();onChanged();}}/>}</>}</AIRead>}
 </AISection>;
}
export function ResourcePanel({api,kind,enabled,seed,onSeedUsed}:{api:ManagedAIAPI;kind:AIKind;enabled:boolean;seed:AIObject|null;onSeedUsed:()=>void}){
 const [cursor,setCursor]=useState<string|undefined>(),[query,setQuery]=useState(''),[selected,setSelected]=useState<string|null>(null),[creating,setCreating]=useState(!!seed);
 const state=useRequest(useCallback(signal=>api.list(kind,cursor,{signal}),[api,kind,cursor]));
 const writable=enabled&&state.phase==='success';
 const close=()=>{setCreating(false);onSeedUsed();};
 return <>
 <AISection title={kind} refresh={state.refresh}>
 <AIWriteReason enabled={writable}/>
 <div className="operations-toolbar"><label>搜尋目前頁面<input type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label><button className="button" type="button" disabled={!writable} onClick={()=>{setCreating(true);setSelected(null);}}>建立資源</button></div>
 <AIRead state={state}>{data=><>
 {aiItems(data.items).length===0?<p>目前沒有資源。</p>:<ul className="operations-list">{aiItems(data.items).filter(row=>{const needle=query.toLowerCase();const d=aiObject(row.definition);return textValue(row.id).toLowerCase().includes(needle)||JSON.stringify(d??{}).toLowerCase().includes(needle);}).map(row=><li key={String(row.id)}><div className="operations-toolbar"><strong>{String(row.id)}</strong><Badge>Revision {String(row.revision)}</Badge><button className="button" type="button" disabled={!readRef(row)} onClick={()=>{setSelected(textValue(row.id));close();}}>查看詳情</button></div><details><summary>資源定義</summary><AIFields data={aiObject(row.definition)??{}}/></details></li>)}</ul>}
 <div className="button-row"><button className="button" type="button" disabled={!cursor} onClick={()=>{setCursor(undefined);setSelected(null);}}>第一頁</button><button className="button" type="button" disabled={typeof data.next_after!=='string'||!data.next_after} onClick={()=>{setCursor(textValue(data.next_after));setSelected(null);}}>下一頁</button></div>
 </>}</AIRead>
 </AISection>
 {creating&&<AISection title="Create Resource"><ResourceEditor api={api} kind={kind} {...(seed?{seed}:{})} enabled={writable} onClose={close} onSaved={()=>{close();state.refresh();}}/></AISection>}
 {selected&&<ResourceInspector key={selected} api={api} kind={kind} id={selected} enabled={writable} onChanged={state.refresh} onRemoved={()=>{setSelected(null);state.refresh();}}/>}
 </>;
}
