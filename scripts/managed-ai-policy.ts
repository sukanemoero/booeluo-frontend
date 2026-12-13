import { aiKinds, validAIID, type AIKind, type AIResponse } from '../src/core/managed-ai.ts';
export type ManagedAIRoute={response:AIResponse;query:readonly string[];required:readonly string[];body:'none'|'json';limit:number;idempotency:boolean;maxBytes:number};
const spec=(response:AIResponse,query:readonly string[]=[],required:readonly string[]=[],body:'none'|'json'='none',limit=100,idempotency=false,maxBytes=32768):ManagedAIRoute=>({response,query,required,body,limit,idempotency,maxBytes});
const positive=(v:string)=>/^[1-9][0-9]{0,15}$/.test(v)&&Number.isSafeInteger(Number(v));
const nonnegative=(v:string)=>v==='0'||positive(v);
/** Only exact implemented method/path pairs. No wildcard proxy. */
export function managedAIRoute(method:string,path:string):ManagedAIRoute|null{
 const parts=path.split('/');
 if(parts[0]!==''||parts[1]!=='v1'||parts[2]!=='ai')return null;
 const k=parts[3],id=parts[4],action=parts[5],kind=k as AIKind,resource=aiKinds.includes(kind);
 if(parts.length===4){
  if(resource){if(method==='GET')return spec('drafts',['after','limit']);if(method==='POST')return spec('draft',[],[],'json');}
  if(k==='bindings'||k==='defaults'){if(method==='GET')return spec('configuration');if(method==='PATCH')return spec('configuration',[],[],'json',100,false,131072);}
  if(method==='GET'){
   if(k==='readiness')return spec('readiness');
   if(k==='runtime')return spec('active');
   if(k==='usage')return spec('usage',['after','limit']);
   if(k==='tests')return spec('tests',['before','limit']);
  }
  if(k==='resolve'&&method==='POST')return spec('resolution',[],[],'json');
 }
 if(parts.length===5){
  if(k==='configurations'){
   if(method==='GET'&&id==='history')return spec('history',['before','limit'],[],'none',20);
   if(method==='GET'&&id==='active')return spec('active');
   if(method==='POST'&&id==='validate')return spec('validation',[],[],'json');
   if(method==='POST'&&(id==='activate'||id==='rollback'))return spec('publication',[],[],'json');
  }
  if(method==='GET'&&k==='runtime'&&id==='clients')return spec('clients');
  if(method==='GET'&&k==='tests'&&id&&positive(id))return spec('test');
  if(resource&&id&&validAIID(kind,id)){
   if(method==='GET')return spec('draft',['revision']);
   if(method==='PATCH')return spec('draft',[],[],'json');
   if(method==='DELETE')return spec('empty',['expected_revision'],['expected_revision']);
  }
 }
 if(parts.length===6){
  if(k==='tests'&&id&&positive(id)&&action==='cancel'&&method==='POST')return spec('test');
  if(resource&&id&&validAIID(kind,id)){
   if(method==='GET'&&action==='revisions')return spec('revisions',['before','limit']);
   if(method==='GET'&&action==='dependencies')return spec('dependencies',['limit']);
   if(method==='POST'&&(action==='test'||(kind==='connections'&&action==='discover')))return spec('test',[],[],'json',100,true,8192);
   if(kind==='connections'&&action==='credential'){
    if(method==='GET')return spec('credential',['revision'],['revision']);
    if(method==='PUT')return spec('credential',[],[],'json',100,false,8192);
    if(method==='DELETE')return spec('credential',['revision','expected_generation'],['revision','expected_generation']);
   }
  }
 }
 return null;
}
export function validManagedAIQuery(route:ManagedAIRoute,query:string):boolean{
 const p=new URLSearchParams(query);
 if([...p.keys()].some(k=>!route.query.includes(k)||p.getAll(k).length!==1)||route.required.some(k=>!p.has(k)))return false;
 for(const [k,v] of p){
  if(k==='after'){if(!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(v))return false;}
  else if(k==='expected_generation'){if(!nonnegative(v))return false;}
  else if(!positive(v)||(k==='limit'&&Number(v)>route.limit))return false;
 }
 return true;
}
