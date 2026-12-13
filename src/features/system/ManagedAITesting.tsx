import { useCallback,useEffect,useRef,useState } from 'react';
import { aiBindings,aiKinds,type AIKind,type AIRef,type AIBinding,type AITestInput,type AITestMode,type AIObject } from '../../core/managed-ai.ts';
import { Badge, Notice, type StatusTone } from '../../shared/ui/common.tsx';
import { ResourceRow, SummaryStrip } from '../../shared/ui/Information.tsx';
import { AICopy,AIActionResult,AIFields,AIPage,AIProperties,AIRead,AISection,AIWriteReason,BindingField,numValue,readRef,useAIAction, useAIRequest } from './managed-ai-ui.tsx';
import { RevisionPicker } from './ManagedAIResourceEditor.tsx';
import type { ManagedAIAPI } from './managed-ai.ts';
import { display, refLabel, testVM, yesNo } from './managed-ai-view-model.ts';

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
 <label>資源類型<select value={kind} disabled={!!initialRef} onChange={e=>{setKind(e.target.value as AIKind);changeRef({id:'',revision:0});testMode('validate');}}>{aiKinds.map(k=><option key={k}>{k}</option>)}</select></label>
 {initialRef?<p>指定版本：{resource.id} · r{resource.revision}</p>:<RevisionPicker api={api} kind={kind} label="測試資源" value={resource} onChange={changeRef}/>}
 <label>測試意圖<select value={mode} onChange={e=>testMode(e.target.value as AITestMode)}><option value="validate">Validate — 靜態驗證</option><option value="probe">Probe — 連線 / Metadata</option><option value="inference" disabled={kind==='connections'}>Inference — Synthetic Fixture</option></select></label>
 {mode==='probe'&&kind==='connections'&&<label className="checkbox-label"><input type="checkbox" checked={discovery} onChange={e=>{setDiscovery(e.target.checked);setExternal(false);}}/>Model Discovery（不代表能力已驗證）</label>}
 {mode==='inference'&&<>
 <BindingField label="Synthetic Fixture Binding" value={binding} onChange={b=>{setBinding(b);setExternal(false);setBillable(false);}} options={aiBindings}/>
 <p>Fixture：{binding}-standard-v1。後端檢查資源及 Fixture 相容性。不會使用正式圖庫素材。</p>
 {kind==='models'&&<RevisionPicker api={api} kind="profiles" label="Test Profile" value={profile} onChange={p=>{setProfile(p);setExternal(false);setBillable(false);}}/>}
 <p>送出前沒有獨立報價 API。此後端版本的付費 Synthetic Fixture Test 只允許一次推論，正數預估成本須不超過 USD 0.10 且符合原生預算；實際費用可能不同。未回報不代表免費。</p>
 <label className="checkbox-label"><input type="checkbox" checked={billable} onChange={e=>setBillable(e.target.checked)}/>額外允許付費推論（後端仍需核准預算）</label>
 </>}
 {mode!=='validate'&&<label className="checkbox-label"><input type="checkbox" checked={external} onChange={e=>setExternal(e.target.checked)}/>明確同意這一次外部請求</label>}
 {!readRef(resource)&&<p className="muted">請先指定有效資源 ID 與精確 Revision。</p>}{mode!=='validate'&&!external&&<p className="muted">尚未明確同意這一次外部請求。</p>}{mode==='inference'&&kind==='models'&&!readRef(profile)&&<p className="muted">Model 推論測試需要指定精確 Test Profile。</p>}
 <button type="submit" className="button" disabled={!allowed}>{mode==='validate'?'Validate':discovery?'Discover Models':mode==='probe'?'Probe':'Inference Test'}</button>
 </fieldset><AIActionResult action={action}/>{action.stale&&<p>請查閱 Testing Center 的歷史紀錄確認是否已受理；不要直接重送。</p>}
 </form>;
}
const testStates:Record<string,{label:string;tone:StatusTone}>={
 queued:{label:'排隊中',tone:'neutral'},running:{label:'執行中',tone:'active'},passed:{label:'通過',tone:'good'},failed:{label:'失敗',tone:'error'},inconclusive:{label:'無法確認',tone:'warning'},canceled:{label:'已取消',tone:'disabled'}
};
function TestStatus({status,stale}:{status:string|null;stale:boolean|null}){
 const observed=status?testStates[status]:undefined;
 return <><Badge tone={observed?.tone??'unknown'}>{observed?.label??'狀態未確認'}</Badge>{stale===true&&<Badge tone="warning">結果已過期</Badge>}</>;
}
function TestIntent({vm}:{vm:ReturnType<typeof testVM>}){
 return vm.discovery===true?'Model Discovery':vm.mode==='validate'?'靜態驗證':vm.mode==='probe'?'連線 Probe':vm.mode==='inference'?'Synthetic Fixture 推論':'模式未確認';
}
function TestDetail({api,id,enabled,onDiscover,onChange,onClose}:{api:ManagedAIAPI;id:number;enabled:boolean;onDiscover:(seed:AIObject)=>void;onChange:()=>void;onClose:()=>void}){
 const heading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{heading.current?.focus();},[id]);
 const state=useAIRequest(useCallback(signal=>api.getTest(id,{signal}),[api,id]));
 const action=useAIAction();
 const running=state.phase==='success'&&state.data.test_id===id&&['queued','running'].includes(String(state.data.status));
 useEffect(()=>{if(!running)return;const timer=window.setInterval(state.refresh,2500);return()=>window.clearInterval(timer);},[running,state.refresh]);
 return <AISection title={'測試紀錄 #'+id} refresh={()=>{action.reset();state.refresh();}}>
 <div className="operations-toolbar"><h3 tabIndex={-1} ref={heading} className="managed-ai-detail-heading">指定測試 #{id}</h3><button type="button" className="button" onClick={onClose}>關閉詳情</button></div>
 <AIRead state={state}>{data=>{
  const vm=testVM(data);
  if(vm.id!==id||!vm.resource||!vm.mode)return <Notice>測試回應與指定紀錄不符或缺少精確資源，操作已停用。</Notice>;
  return <>
  <ResourceRow primary={<TestIntent vm={vm}/>} secondary={refLabel(vm.resource)} status={<TestStatus status={vm.status} stale={vm.stale}/>}/>
  <SummaryStrip compact label="測試結果" items={[
   {id:'duration',label:'實測耗時 ms',value:display(vm.duration)},
   {id:'actual',label:'實際回報 USD',value:display(vm.actual)},
   {id:'estimated',label:'估計 USD',value:display(vm.estimated)},
   {id:'settlement',label:'結算狀態',value:display(vm.settlement),detail:display(vm.costStatus)}
  ]}/>
  <AIProperties items={[
   ['測試資源類型',display(vm.resourceType)],['資源（精確版本）',refLabel(vm.resource)],['Connection',refLabel(vm.connection)],['Credential Generation',display(vm.generation)],['Fixture',display(vm.fixture)],['Test Profile',refLabel(vm.profile)],['允許外部請求',yesNo(vm.external)],['允許付費',yesNo(vm.billable)],['回報模型',display(vm.model)],['安全錯誤代碼',display(vm.code)],['建立時間',display(vm.created)],['開始時間',display(vm.started)],['結束時間',display(vm.finished)]
  ]}/>
  {vm.stale===true&&<Notice>此測試所綁定的資源或憑證已改變，結果不可作目前版本的驗證依據。</Notice>}
  {vm.status==='passed'&&vm.mode!=='inference'&&<p className="muted">此結果不代表已成功進行模型推論。</p>}
  {data.discovery===true&&data.status==='passed'&&data.stale===false&&Array.isArray(data.models)&&readRef(data.resource)&&<><h3>Discovery 候選</h3><p>僅代表模型清單回報；尚未驗證能力。</p><ul className="managed-ai-rows">{data.models.filter((m):m is string=>typeof m==='string').map((name,i)=><li key={name+':'+i}><ResourceRow primary={<AICopy label="Model ID" value={name}/>} actions={<button className="button" type="button" disabled={!enabled} onClick={()=>{const ref=readRef(data.resource);if(ref)onDiscover({connection:ref,model_name:name,model_revision:''});}}>建立 Model 草稿</button>}/></li>)}</ul></>}
  <button className="button" type="button" disabled={!enabled||!running||action.busy||action.stale} onClick={()=>void action.run('取消測試？已發出的 Provider 請求及費用不一定能撤回。',()=>api.cancel(id,true),()=>{state.refresh();onChange();})}>取消測試</button>
  {!running&&<p className="muted">只有後端回報排隊或執行中的測試可提出取消。</p>}
  <AIFields data={data}/>
  </>;
 }}</AIRead><AIActionResult action={action}/>
 </AISection>;
}
export function TestingCenter({api,enabled,onDiscover}:{api:ManagedAIAPI;enabled:boolean;onDiscover:(seed:AIObject)=>void}){
 const [cursor,setCursor]=useState<string|number|undefined>(),[selected,setSelected]=useState<number|null>(null);
 const origin=useRef<HTMLButtonElement|null>(null),historyHeading=useRef<HTMLParagraphElement>(null),restoreFocus=useRef(false);
 useEffect(()=>{if(selected!==null||!restoreFocus.current)return;restoreFocus.current=false;const trigger=origin.current;if(trigger?.isConnected&&!trigger.disabled)trigger.focus();else historyHeading.current?.focus();},[selected]);
 const closeDetail=()=>{restoreFocus.current=selected!==null;setSelected(null);};
 const state=useAIRequest(useCallback(signal=>api.read('tests',cursor,{signal}),[api,cursor]));
 const available=enabled&&state.phase==='success';
 return <><Notice>Validate、Probe、Inference 與 Runtime Ready 不同。測試只在明確操作時送出；背景更新只讀取狀態。成本未知不等於免費。</Notice>
 <AISection title="建立測試"><TestForm api={api} enabled={available} onRecord={r=>{const id=numValue(r.test_id);if(id>0)setSelected(id);state.refresh();}}/></AISection>
 <div className={'managed-ai-split'+(selected!==null?' has-detail':'')}>
 <AISection title="測試歷史" refresh={state.refresh}><p className="muted managed-ai-detail-heading" tabIndex={-1} ref={historyHeading}>選取紀錄檢視精確測試結果。</p><AIRead state={state}>{data=><AIPage data={data} cursor={cursor} setCursor={v=>{setCursor(v);setSelected(null);}} summary={row=>{
  const vm=testVM(row);
  return <>#{display(vm.id)} · <TestIntent vm={vm}/><div className="managed-ai-summary-line"><TestStatus status={vm.status} stale={vm.stale}/><span className="muted">{refLabel(vm.resource)} · {display(vm.created)}</span></div></>;
 }} choose={row=>{
  const vm=testVM(row);
  return <button className="button" type="button" disabled={vm.id===null||vm.id<1||!vm.resource} aria-pressed={vm.id!==null&&selected===vm.id} onClick={e=>{if(vm.id!==null&&vm.id>0){origin.current=e.currentTarget;setSelected(vm.id);}}}>查看結果</button>;
 }}/>}</AIRead></AISection>
 {selected!==null&&<TestDetail key={selected} api={api} id={selected} enabled={available} onDiscover={onDiscover} onChange={state.refresh} onClose={closeDetail}/>}
 </div></>;
}
