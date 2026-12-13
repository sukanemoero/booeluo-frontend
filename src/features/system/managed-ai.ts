import { AppError } from '../../core/errors.ts';
import type { RequestContext } from '../../core/contracts.ts';
import { aiKinds, validAIID, aiObject, projectAIResponse, type AIKind, type AIObject, type AIDefinition, type AIRef, type AIConfig, type AITestInput, type AIResponse } from '../../core/managed-ai.ts';
import type { ManagedJsonClient, Query } from '../../infrastructure/http/client.ts';
export type AIView='bindings'|'defaults'|'history'|'active'|'readiness'|'runtime'|'clients'|'usage'|'tests';
const views:Record<AIView,readonly [string,AIResponse]>={
 bindings:['bindings','configuration'],defaults:['defaults','configuration'],history:['configurations/history','history'],
 active:['configurations/active','active'],readiness:['readiness','readiness'],runtime:['runtime','active'],clients:['runtime/clients','clients'],usage:['usage','usage'],tests:['tests','tests']
};
type ConfigEdit=Pick<AIConfig,'profiles'|'strategies'|'bindings'>;
export type ResolveInput={revision:number;requirement:{capability:string;contract?:string;space?:string;scope?:string;role?:string};requested:{profile?:AIRef;strategy?:AIRef}};
export interface ManagedAIAPI {
 list(kind:AIKind,after?:string,ctx?:RequestContext):Promise<AIObject>;
 inspect(kind:AIKind,id:string,section:'head'|'revisions'|'dependencies'|'credential',revision?:number,before?:number,ctx?:RequestContext):Promise<AIObject>;
 read(view:AIView,cursor?:string|number,ctx?:RequestContext):Promise<AIObject>;
 getTest(id:number,ctx?:RequestContext):Promise<AIObject>;
 canWrite(ctx?:RequestContext):Promise<boolean>;
 save(kind:AIKind,id:string,definition:AIDefinition,expected:number|null,confirmed:boolean):Promise<AIObject>;
 remove(kind:AIKind,ref:AIRef,confirmed:boolean):Promise<void>;
 setCredential(ref:AIRef,generation:number,key:string,confirmed:boolean):Promise<AIObject>;
 revokeCredential(ref:AIRef,generation:number,confirmed:boolean):Promise<AIObject>;
 saveConfig(expected:number,edit:ConfigEdit,defaultsOnly:boolean,confirmed:boolean):Promise<AIObject>;
 validate(revision:number,confirmed:boolean):Promise<AIObject>;
 resolve(input:ResolveInput,confirmed:boolean):Promise<AIObject>;
 publish(action:'activate'|'rollback',source:number,expectedActive:number,confirmed:boolean):Promise<AIObject>;
 enqueue(kind:AIKind,id:string,input:AITestInput,discovery:boolean,idempotencyKey:string,confirmed:boolean):Promise<AIObject>;
 cancel(id:number,confirmed:boolean):Promise<AIObject>;
}
function invalid():never{throw new AppError('validation','請檢查資源、版本與必要確認。');}
function conflict():never{throw new AppError('conflict','後端版本或狀態已變更，請重新讀取並比對後再決定。');}
function pathFor(kind:AIKind,id?:string):string{
 if(!aiKinds.includes(kind)||(id!==undefined&&!validAIID(kind,id)))return invalid();
 return '/v1/ai/'+kind+(id===undefined?'':'/'+id);
}
function revision(n:number,zero=false):number{if(!Number.isSafeInteger(n)||n<(zero?0:1))return invalid();return n;}
function testPath(id:number){return '/v1/ai/tests/'+revision(id);}
function mapped(raw:unknown,shape:AIResponse){try{return projectAIResponse(shape,raw);}catch{throw new AppError('unavailable','AI 管理回應格式不符，請重新讀取狀態。');}}
function unknown():never{throw new AppError('acceptance_unknown','操作可能已受理；請先重新讀取後端紀錄，不會自動重送。');}
function mutation(raw:unknown,shape:AIResponse):AIObject{try{return projectAIResponse(shape,raw);}catch{return unknown();}}
function sameRef(raw:unknown,ref:AIRef):boolean{const v=aiObject(raw);return v?.id===ref.id&&v.revision===ref.revision;}
function savedDraft(v:AIObject,kind:AIKind,id:string,expected:number):AIObject{
 if(v.kind!==kind||v.id!==id||typeof v.revision!=='number'||v.revision<=expected)return unknown();
 return v;
}
export function createLiveManagedAIAPI(http:ManagedJsonClient):ManagedAIAPI{
 const get=async(path:string,shape:AIResponse,q?:Query,ctx?:RequestContext)=>mapped(await http.get(path,q,ctx),shape);
 const canWrite=async(ctx?:RequestContext)=>aiObject(await http.get('/v1/frontend/diagnostics',undefined,ctx))?.admin_writes_enabled===true;
 const authorize=async(confirmed:boolean)=>{if(!confirmed)return invalid();if(!await canWrite())throw new AppError('forbidden','本機管理寫入尚未啟用。');};
 const head=async(kind:AIKind,id:string,rev?:number)=>{const d=await get(pathFor(kind,id),'draft',{revision:rev});if(d.kind!==kind||d.id!==id||typeof d.revision!=='number'||d.revision<1||rev!==undefined&&d.revision!==rev)throw new AppError('unavailable','資源或 Revision 回應不符。');return d;};
 const current=async(kind:AIKind,id:string,expected:number)=>{const d=await head(kind,id);if(d.revision!==revision(expected))return conflict();return d;};
 const credential=async(ref:AIRef,gen:number)=>{const v=await get(pathFor('connections',ref.id)+'/credential','credential',{revision:revision(ref.revision)});if(!sameRef(v.connection,ref)||v.generation!==revision(gen,true))return conflict();return v;};
 const config=()=>get('/v1/ai/bindings','configuration');
 const active=()=>get('/v1/ai/configurations/active','active');
 const post=async(path:string,body:unknown,shape:AIResponse,key?:string)=>mutation(await http.post(path,body,undefined,key?{idempotencyKey:key}:undefined),shape);
 return {
  canWrite,
  list:(kind,after,ctx)=>get(pathFor(kind),'drafts',{after,limit:20},ctx),
  inspect(kind,id,section,rev,before,ctx){
   const path=pathFor(kind,id);
   switch(section){
    case 'head':return get(path,'draft',{revision:rev},ctx);
    case 'revisions':return get(path+'/revisions','revisions',{before,limit:20},ctx);
    case 'dependencies':return get(path+'/dependencies','dependencies',{limit:100},ctx);
    case 'credential':if(kind!=='connections'||rev===undefined)return invalid();return get(path+'/credential','credential',{revision:revision(rev)},ctx);
   }
  },
  read(view,cursor,ctx){
   const spec=views[view];
   const q:Query|undefined=view==='history'||view==='tests'?{before:typeof cursor==='number'?cursor:undefined,limit:20}:view==='usage'?{after:typeof cursor==='string'?cursor:undefined,limit:20}:undefined;
   return get('/v1/ai/'+spec[0],spec[1],q,ctx);
  },
  getTest:(id,ctx)=>get(testPath(id),'test',undefined,ctx),
  async save(kind,id,definition,expected,confirmed){
   const path=pathFor(kind,id);await authorize(confirmed);
   if(expected===null){
    await get(pathFor(kind),'drafts',{limit:1});
    return savedDraft(await post(pathFor(kind),{id,definition},'draft'),kind,id,0);
   }
   await current(kind,id,expected);
   return savedDraft(mutation(await http.patch(path,{expected_revision:expected,definition}),'draft'),kind,id,expected);
  },
  async remove(kind,ref,confirmed){
   await authorize(confirmed);await current(kind,ref.id,ref.revision);
   const dep=await get(pathFor(kind,ref.id)+'/dependencies','dependencies',{limit:100});
   if(dep.head_revision!==ref.revision||dep.deletable!==true)return conflict();
   await http.delete(pathFor(kind,ref.id),undefined,{query:{expected_revision:ref.revision}});
  },
  async setCredential(ref,generation,key,confirmed){
   if(!key||new TextEncoder().encode(key).length>4096)return invalid();
   await authorize(confirmed);await credential(ref,generation);
   const result=mutation(await http.put(pathFor('connections',ref.id)+'/credential',{revision:ref.revision,expected_generation:generation,api_key:key}),'credential');
   if(!sameRef(result.connection,ref)||result.configured!==true||result.revoked===true||typeof result.generation!=='number'||result.generation<=generation)return unknown();return result;
  },
  async revokeCredential(ref,generation,confirmed){
   await authorize(confirmed);await credential(ref,revision(generation));
   const result=mutation(await http.delete(pathFor('connections',ref.id)+'/credential',undefined,{query:{revision:ref.revision,expected_generation:generation}}),'credential');
   if(!sameRef(result.connection,ref)||result.revoked!==true)return unknown();return result;
  },
  async saveConfig(expected,edit,defaultsOnly,confirmed){
   await authorize(confirmed);const before=await config();if(before.revision!==revision(expected,true))return conflict();
   const body=defaultsOnly?{expected_revision:expected,bindings:edit.bindings}:{expected_revision:expected,...edit};
   const result=mutation(await http.patch('/v1/ai/'+(defaultsOnly?'defaults':'bindings'),body),'configuration');if(typeof result.revision!=='number'||result.revision<=expected)return unknown();return result;
  },
  async validate(rev,confirmed){await authorize(confirmed);await config();return post('/v1/ai/configurations/validate',{draft_revision:revision(rev)},'validation');},
  async resolve(input,confirmed){await authorize(confirmed);await config();revision(input.revision);return post('/v1/ai/resolve',input,'resolution');},
  async publish(action,source,expectedActive,confirmed){
   if(action!=='activate'&&action!=='rollback')return invalid();
   await authorize(confirmed);const before=await active();
   if(aiObject(before.configuration)?.revision!==revision(expectedActive,true))return conflict();
   if(action==='activate'&&(await config()).revision!==source)return conflict();
   const result=await post('/v1/ai/configurations/'+action,{source_revision:revision(source),expected_active_revision:expectedActive},'publication');
   if(result.source_revision!==source||result.previous_revision!==expectedActive||typeof result.revision!=='number'||result.revision<=expectedActive)return unknown();return result;
  },
  async enqueue(kind,id,input,discovery,key,confirmed){
   if(input.mode!=='validate'&&input.mode!=='probe'&&input.mode!=='inference')return invalid();
   if(input.allow_external!==(input.mode!=='validate')||discovery&&(kind!=='connections'||input.mode!=='probe')||kind==='connections'&&input.mode==='inference')return invalid();
   if(!/^[A-Za-z0-9._-]{1,128}$/.test(key))return invalid();
   await authorize(confirmed);await get('/v1/ai/tests','tests',{limit:1});
   await head(kind,id,revision(input.expected_revision));
   const result=await post(pathFor(kind,id)+(discovery?'/discover':'/test'),input,'test',key);
   if(result.resource_type!==kind||!sameRef(result.resource,{id,revision:input.expected_revision})||result.mode!==input.mode||typeof result.test_id!=='number'||result.test_id<1)return unknown();return result;
  },
  async cancel(id,confirmed){
   await authorize(confirmed);const before=await get(testPath(id),'test');
   if(!['queued','running'].includes(String(before.status)))return conflict();
   return post(testPath(id)+'/cancel',undefined,'test');
  }
 };
}
