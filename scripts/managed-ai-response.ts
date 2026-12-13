import type { IncomingMessage,ServerResponse } from 'node:http';
import { projectAIResponse,type AIResponse } from '../src/core/managed-ai.ts';
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'",'Referrer-Policy':'no-referrer'};
const codes=new Set(['not_enabled','not_found','invalid_argument','forbidden','unauthenticated','configuration_conflict','resource_in_use','profile_not_configured','profile_not_allowed','profile_incompatible','endpoint_not_allowed','credential_missing','credential_authority_unavailable','test_capacity_exhausted','test_mode_unsupported','managed_runtime_unavailable','ai_disabled','budget_exhausted','budget_unavailable','timeout','unavailable','internal_error','idempotency_conflict']);
/** Never forward raw management response/error objects or upstream headers. */
export function managedAIResponse(reply:IncomingMessage,res:ServerResponse,kind:AIResponse,secrets:readonly (string|null)[]){
 let size=0;let chunks:Buffer[]=[];
 const finish=(status:number,body:unknown)=>{
  if(res.destroyed||res.writableEnded)return;
  res.writeHead(status,headers);res.end(JSON.stringify(body));
 };
 const reject=()=>{finish(502,{error:{code:'invalid_upstream_response'}});reply.destroy();};
 reply.on('data',(chunk:Buffer)=>{
  size+=chunk.length;
  if(size>2*1024*1024){chunks=[];reject();return;}
  chunks.push(chunk);
 });
 reply.on('error',reject);
 reply.on('end',()=>{
  if(res.destroyed||res.writableEnded)return;
  try{
   const raw=JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;chunks=[];
   const status=reply.statusCode??502;
   if(status>=400){
    const e=(raw as {error?:{code?:unknown}}|null)?.error;
    finish(status,{error:{code:typeof e?.code==='string'&&codes.has(e.code)?e.code:'unavailable'}});return;
   }
   if(kind==='empty')return reject();
   const data=projectAIResponse(kind,raw);
   const encoded=JSON.stringify(data);
   if(secrets.some(s=>s&&encoded.includes(s)))return reject();
   finish(status,data);
  }catch{reject();}
 });
}
