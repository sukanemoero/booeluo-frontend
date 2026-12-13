/** Managed AI control-plane contract. Backend baseline 090e7147d4cd8ab4.
 * Shared by the gateway and feature adapter; never performs transport or resolution.
 */
export const aiKinds=['connections','models','profiles','strategies'] as const;
export type AIKind=typeof aiKinds[number];
export const aiBindings=['vision','content_rating','regions','compare','embedding','semantic','affective','subject','region_embedding','enriched','rerank'] as const;
export type AIBinding=typeof aiBindings[number];
export const aiID=/^[a-z0-9][a-z0-9._-]{0,63}$/;
export const connectionID=/^[a-z][a-z0-9_-]{0,62}$/;
export const validAIID=(kind:AIKind,id:string)=> (kind==='connections'?connectionID:aiID).test(id);
export const vectorBindings:readonly AIBinding[]=['embedding','semantic','affective','subject','region_embedding','enriched'];
export type AIRef={id:string;revision:number};
export type AIConnection={target:string;dialect:string;base_url:string;auth:string;billing:string;budget_account_id:string;connect_timeout_ms?:number;request_timeout_ms?:number;max_request_bytes?:number;max_response_bytes?:number};
export type AIModel={connection:AIRef;model_name:string;model_revision:string;bindings:AIBinding[]};
export type AIPrices={snapshot:string;prompt_per_m?:string;completion_per_m?:string;image_per_m?:string;request_usd?:string};
export type AIAdapterOptions={zdr?:boolean;reasoning_effort?:string;max_long_side?:number;max_image_bytes?:number;input_type?:string;vision_validation_policy?:string;vision_output_policy?:string;vision_content_rating?:boolean;vision_completion_cap?:number;vision_provider_max_tokens?:number;vision_provider_context_tokens?:number;rating_detail_contract?:string;max_regions?:number};
export type AIProfile={model:AIRef;binding:AIBinding;routing_only?:string[];prices?:AIPrices;vector_space_id?:string;dimensions?:number;temperature?:number;max_output_tokens?:number;top_n?:number;adapter?:AIAdapterOptions};
export type AIStrategy={binding:AIBinding;primary_profile:AIRef};
export type AIDefinition={connection:AIConnection}|{model:AIModel}|{profile:AIProfile}|{strategy:AIStrategy};
export type AIDraft=AIRef&{kind:AIKind;definition:AIDefinition;updated_at:string};
export type AIConfig={revision:number;profiles:{profile:AIRef;priority:number}[];strategies:AIRef[];bindings:{capability:AIBinding;default_profile?:AIRef;default_strategy?:AIRef;auto_first_eligible:boolean}[]};
export type AITestMode='validate'|'probe'|'inference';
export type AITestInput={expected_revision:number;mode:AITestMode;allow_external:boolean;fixture_id?:string;allow_billable?:boolean;test_profile?:AIRef};
export type AIValue=string|number|boolean|null|AIObject|AIValue[];
export interface AIObject{[key:string]:AIValue}
export const aiObject=(v:unknown):AIObject|null=>v&&typeof v==='object'&&!Array.isArray(v)?v as AIObject:null;
export const aiItems=(v:unknown):AIObject[]=>Array.isArray(v)?v.filter((x):x is AIObject=>!!aiObject(x)):[];
export type AIResponse='draft'|'drafts'|'revisions'|'dependencies'|'credential'|'configuration'|'history'|'active'|'clients'|'usage'|'readiness'|'tests'|'test'|'validation'|'resolution'|'publication'|'empty';
type Shape='s'|'n'|'i'|'b'|'url'|{[key:string]:Shape}|readonly [Shape];
const ref={id:'s',revision:'i'} as const;
const connection={dialect:'s',target:'s',base_url:'url',auth:'s',billing:'s',budget_account_id:'s',connect_timeout_ms:'i',request_timeout_ms:'i',max_request_bytes:'i',max_response_bytes:'i'} as const;
const model={connection:ref,model_name:'s',model_revision:'s',bindings:['s']} as const;
const prices={snapshot:'s',prompt_per_m:'s',completion_per_m:'s',image_per_m:'s',request_usd:'s'} as const;
const adapter={zdr:'b',reasoning_effort:'s',max_long_side:'i',max_image_bytes:'i',input_type:'s',vision_validation_policy:'s',vision_output_policy:'s',vision_content_rating:'b',vision_completion_cap:'i',vision_provider_max_tokens:'i',vision_provider_context_tokens:'i',rating_detail_contract:'s',max_regions:'i'} as const;
const profile={model:ref,binding:'s',routing_only:['s'],prices,vector_space_id:'s',dimensions:'i',temperature:'n',max_output_tokens:'i',top_n:'i',adapter} as const;
const strategy={binding:'s',primary_profile:ref} as const;
const draft={kind:'s',id:'s',revision:'i',definition:{connection,model,profile,strategy},updated_at:'s'} as const;
const configuration={revision:'i',profiles:[{profile:ref,priority:'i'}],strategies:[ref],bindings:[{capability:'s',default_profile:ref,default_strategy:ref,auto_first_eligible:'b'}],created_at:'s'} as const;
const observation={role:'s',instance_id:'s',observed_revision:'i',seen_at:'s',clients:{entries:'i',in_use:'i',idle:'i',initializing:'i',waiters:'i',closing:'i',max_entries:'i',max_waiters:'i'}} as const;
const budget={account:'s',available:'b',cap_usd:'s',settled_usd:'s',reserved_usd:'s',remaining_usd:'s',unresolved_usd:'s',attempts:'i',max_attempts:'i',open_reservations:'i',unknown_reservations:'i',blocked_reason:'s'} as const;
const test={test_id:'i',resource_type:'s',resource:ref,connection:ref,credential_generation:'i',mode:'s',allow_external:'b',discovery:'b',fixture_id:'s',allow_billable:'b',test_profile:ref,status:'s',code:'s',models:['s'],stale:'b',created_at:'s',started_at:'s',finished_at:'s',duration_ms:'i',estimated_usd:'s',cost_usd:'s',cost_status:'s',settlement:'s',reservation_id:'s',provider_record_id:'s',observed_model:'s'} as const;
const shapes:Record<Exclude<AIResponse,'empty'>,Shape>={
 draft,drafts:{items:[draft],next_after:'s'},revisions:{items:[draft],next_before:'i'},
 dependencies:{kind:'s',id:'s',head_revision:'i',referenced:'b',registered:'b',credential_configured:'b',deletable:'b',references:[{kind:'s',ref}],truncated:'b'},
 credential:{connection:ref,generation:'i',configured:'b',revoked:'b',updated_at:'s'},
 configuration,history:{items:[configuration],next_before:'i'},
 active:{configuration,draft_revision:'i',observations:[observation],runtime_verified:'b'},
 clients:{active_revision:'i',items:[observation]},usage:{items:[budget],next_after:'s'},
 readiness:{enabled:'b',generated_at:'s',default_plan:'s',plans:[{version:'s',ai:'b',available:'b'}],capabilities:[{capability:'s',configured:'b',ready:'b',profile_id:'s',model:'s',connection:'s',blocked_code:'s',blocked_reason:'s'}],budget:[budget]},
 tests:{items:[test],next_before:'i'},test,validation:{revision:'i',valid:'b',execution_profiles:['s'],runtime_verified:'b'},
 resolution:{release:'i',profile:ref,execution_profile_id:'s',strategy:ref,source:'s'},
 publication:{revision:'i',source_revision:'i',previous_revision:'i',action:'s',runtime_verified:'b'}
};
const required:Record<Exclude<AIResponse,'empty'>,readonly string[]>={
 draft:['kind','id','revision','definition'],drafts:['items'],revisions:['items'],dependencies:['head_revision','deletable'],credential:['connection','generation','configured','revoked'],configuration:['revision','profiles','strategies','bindings'],history:['items'],active:['configuration','draft_revision','runtime_verified'],clients:['active_revision','items'],usage:['items'],readiness:['enabled','capabilities'],tests:['items'],test:['test_id','resource_type','resource','mode','status'],validation:['revision','valid'],resolution:['release','profile','execution_profile_id','source'],publication:['revision','source_revision','action','runtime_verified']
};
function fail():never{throw new Error('Invalid managed AI response');}
function project(shape:Shape,raw:unknown):AIValue{
 if(raw===null)return Array.isArray(shape)?[]:null;
 if(typeof shape==='string'){
   if(shape==='b')return typeof raw==='boolean'?raw:fail();
   if(shape==='n'||shape==='i')return typeof raw==='number'&&Number.isFinite(raw)&&(shape==='n'||Number.isSafeInteger(raw))?raw:fail();
   if(typeof raw!=='string'||raw.length>2048||/[\u0000-\u001f\u007f]/.test(raw))return fail();
   if(shape==='url'){try{const u=new URL(raw);if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.search||u.hash)return fail();}catch{return fail();}}
   return raw;
 }
 if(Array.isArray(shape)){if(!Array.isArray(raw)||raw.length>500)return fail();return raw.map(v=>project(shape[0] as Shape,v));}
 const source=aiObject(raw);if(!source)return fail();
 const result:AIObject={};
 for(const [key,rule] of Object.entries(shape as Record<string,Shape>))if(Object.hasOwn(source,key))result[key]=project(rule,source[key]);
 return result;
}
/** Explicit field allowlist; unknown fields (including any accidental secrets) are dropped. */
export function projectAIResponse(kind:AIResponse,raw:unknown):AIObject{
 if(kind==='empty')return {};
 const result=aiObject(project(shapes[kind],raw));if(!result||required[kind].some(k=>result[k]==null))return fail();
 return result;
}
