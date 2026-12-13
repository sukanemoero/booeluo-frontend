import { useCallback,useEffect,useState } from 'react';
import { aiBindings,aiKinds,type AIKind,type AIRef,type AIBinding,type AITestInput,type AITestMode,type AIObject } from '../../core/managed-ai.ts';
import { useRequest } from '../../shared/use-request.ts';
import { Notice } from '../../shared/ui/common.tsx';
import { AIActionResult,AIFields,AIPage,AIRead,AISection,AIWriteReason,BindingField,numValue,readRef,useAIAction } from './managed-ai-ui.tsx';
import { RevisionPicker } from './ManagedAIResourceEditor.tsx';
import type { ManagedAIAPI } from './managed-ai.ts';

export function TestForm({api,enabled,initialKind='connections',initialRef,onRecord}:{api:ManagedAIAPI;enabled:boolean;initialKind?:AIKind;initialRef?:AIRef;onRecord?:(record:AIObject)=>void}){
 const [kind,setKind]=useState<AIKind>(initialKind);
 const [resource,setResource]=useState<AIRef>(initialRef??{id:'',revision:0});
 const [mode,setMode]=useState<AITestMode>('validate'),[discovery,setDiscovery]=useState(false);
 const [external,setExternal]=useState(false),[billable,setBillable]=useState(false);
 const [binding,setBinding]=useState<AIBinding>('vision'),[profile,setProfile]=useState<AIRef>({id:'',revision:0});
 const action=useAIAction();
 const allowed=enabled&&!action.busy&&!action.stale&&!!readRef(resource)&&(mode==='validate'||external)&&(mode!=='inference'||kind!=='connections'&&(kind!=='models'||!!readRef(profile)));
 const testMode=(m:AITestMode)=>{setMode(m);setExternal(false);setBillable(false);setDiscovery(false);};
 const changeRef=(r:AIRef)=>{setResource(r);setExternal(false);setBillable(false);};
 return <form className="managed-ai-form" onSubmit={e=>{
  e.preventDefault();if(!allowed)return;
  const input:AITestInput={expected_revision:resource.revision,mode,allow_external:mode!=='validate'&&external};
  if(mode==='inference'){input.fixture_id=binding+'-standard-v1';input.allow_billable=billable;if(kind==='models')input.test_profile=profile;}
  void action.run(mode==='validate'?'執行靜態驗證（不發送 Provider 請求）？':mode==='probe'?'確認對指定 Connection 發送 Probe？':'確認使用 Synthetic Fixture 執行推論？可能產生費用。',async()=>{
   const result=await api.enqueue(kind,resource.id,input,discovery,crypto.randomUUID(),true);onRecord?.(result);return result;
  },()=>{setExternal(false);setBillable(false);});
 }}>
 <AIWriteReason enabled={enabled}/>
 <fieldset className="managed-ai-form" disabled={!enabled||action.busy||action.stale}>
 <label>Resource type<select value={kind} disabled={!!initialRef} onChange={e=>{setKind(e.target.value as AIKind);changeRef({id:'',revision:0});testMode('validate');}}>{aiKinds.map(k=><option key={k}>{k}</option>)}</select></label>
 {initialRef?<p>指定版本：{resource.id} · r{resource.revision}</p>:<RevisionPicker api={api} kind={kind} label="測試資源" value={resource} onChange={changeRef}/>}
 <label>Mode<select value={mode} onChange={e=>testMode(e.target.value as AITestMode)}><option value="validate">Validate — 靜態驗證</option><option value="probe">Probe — 連線 / Metadata</option><option value="inference" disabled={kind==='connections'}>Inference — Synthetic Fixture</option></select></label>
 {mode==='probe'&&kind==='connections'&&<label className="checkbox-label"><input type="checkbox" checked={discovery} onChange={e=>{setDiscovery(e.target.checked);setExternal(false);}}/>Model Discovery（不代表能力已驗證）</label>}
 {mode==='inference'&&<>
 <BindingField label="Synthetic Fixture Binding" value={binding} onChange={b=>{setBinding(b);setExternal(false);setBillable(false);}} options={aiBindings}/>
 <p>Fixture：{binding}-standard-v1。後端檢查資源及 Fixture 相容性。不會使用正式圖庫素材。</p>
 {kind==='models'&&<RevisionPicker api={api} kind="profiles" label="Test Profile" value={profile} onChange={p=>{setProfile(p);setExternal(false);setBillable(false);}}/>}
 <p>送出前沒有獨立報價 API。此後端版本的付費 Synthetic Fixture Test 只允許一次推論，正數預估成本須不超過 USD 0.10 且符合原生預算；實際費用可能不同。未回報不代表免費。</p>
 <label className="checkbox-label"><input type="checkbox" checked={billable} onChange={e=>setBillable(e.target.checked)}/>額外允許付費推論（後端仍需核准預算）</label>
 </>}
 {mode!=='validate'&&<label className="checkbox-label"><input type="checkbox" checked={external} onChange={e=>setExternal(e.target.checked)}/>明確同意這一次外部請求</label>}
 <button type="submit" className="button" disabled={!allowed}>{mode==='validate'?'Validate':discovery?'Discover Models':mode==='probe'?'Probe':'Inference Test'}</button>
 </fieldset><AIActionResult action={action}/>{action.stale&&<p>請查閱 Testing Center 的歷史紀錄確認是否已受理；不要直接重送。</p>}
 </form>;
}
function TestDetail({api,id,enabled,onDiscover,onChange}:{api:ManagedAIAPI;id:number;enabled:boolean;onDiscover:(seed:AIObject)=>void;onChange:()=>void}){
 const state=useRequest(useCallback(signal=>api.getTest(id,{signal}),[api,id]));
 const action=useAIAction();
 const running=state.phase==='success'&&['queued','running'].includes(String(state.data.status));
 useEffect(()=>{if(!running)return;const timer=window.setInterval(state.refresh,2500);return()=>window.clearInterval(timer);},[running,state.refresh]);
 return <AISection title={'Test #'+id} refresh={()=>{action.reset();state.refresh();}}>
 <AIRead state={state}>{data=><><AIFields data={data}/>
 {data.stale===true&&<Notice>此測試所綁定的資源或憑證已改變，結果不可作目前版本的驗證依據。</Notice>}
 {data.discovery===true&&data.status==='passed'&&data.stale!==true&&Array.isArray(data.models)&&readRef(data.resource)&&<><h3>Discovery 候選</h3><p>僅代表模型清單回報；尚未驗證能力。</p><ul className="operations-list">{data.models.filter((m):m is string=>typeof m==='string').map(name=><li key={name}><div className="operations-toolbar"><span>{name}</span><button className="button" type="button" disabled={!enabled} onClick={()=>{const ref=readRef(data.resource);if(ref)onDiscover({connection:ref,model_name:name,model_revision:''});}}>建立 Model 草稿</button></div></li>)}</ul></>}
 <button className="button" type="button" disabled={!enabled||!running||action.busy||action.stale} onClick={()=>void action.run('取消測試？已發出的 Provider 請求及費用不一定能撤回。',()=>api.cancel(id,true),()=>{state.refresh();onChange();})}>取消測試</button>
 </>}</AIRead><AIActionResult action={action}/>
 </AISection>;
}
export function TestingCenter({api,enabled,onDiscover}:{api:ManagedAIAPI;enabled:boolean;onDiscover:(seed:AIObject)=>void}){
 const [cursor,setCursor]=useState<string|number|undefined>(),[selected,setSelected]=useState<number|null>(null);
 const state=useRequest(useCallback(signal=>api.read('tests',cursor,{signal}),[api,cursor]));
 const available=enabled&&state.phase==='success';
 return <><Notice>Validate、Probe、Inference 與 Runtime Ready 不同。測試只在明確操作時送出；背景更新只讀取狀態。</Notice>
 <AISection title="New AI Test"><TestForm api={api} enabled={available} onRecord={r=>{const id=numValue(r.test_id);if(id>0)setSelected(id);state.refresh();}}/></AISection>
 <AISection title="Test History" refresh={state.refresh}><AIRead state={state}>{data=><AIPage data={data} cursor={cursor} setCursor={v=>{setCursor(v);setSelected(null);}} choose={row=><button className="button" type="button" disabled={numValue(row.test_id)<1} onClick={()=>setSelected(numValue(row.test_id))}>查看 Test #{String(row.test_id)}</button>}/>}</AIRead></AISection>
 {selected!==null&&<TestDetail key={selected} api={api} id={selected} enabled={available} onDiscover={onDiscover} onChange={state.refresh}/>}
 </>;
}
