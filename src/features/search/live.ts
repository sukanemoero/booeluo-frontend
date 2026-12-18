import type { RequestContext } from '../../core/contracts.ts';
import { AppError } from '../../core/errors.ts';
import type { JsonClient } from '../../infrastructure/http/client.ts';
import { array, integer, invalidResponse, record, string, uuid } from '../../infrastructure/http/client.ts';
import { maxCandidateWindow, validCandidateWindow } from './search-policy.ts';

export const scopes = ['full','region','text','enriched'] as const;
export type Scope = typeof scopes[number];
export type TextSpace = Readonly<{ id: string; dimension: number; metric: string; profiles: readonly string[]; description: string; documents: readonly Scope[]; imageOrigins: readonly ('full'|'enriched')[] }>;
export type Catalog = Readonly<{spaces:readonly TextSpace[]; rerankProfiles:readonly string[]; networkAI?:boolean|null; defaultQuery?:Readonly<{spaceId:string;profileId:string}>; defaultRerank?:string}>;
export type Target = Readonly<{spaceId:string; profileId:string; scopes:readonly Scope[]}>;
export type StoredImageOrigin = Readonly<{assetId:string; revision:number; spaceId:string; originScope:'full'|'enriched'; scopes:readonly Scope[]}>;
export const intents = ['auto','general','appearance','mood','visual','relationship','comprehensive','tags','structured'] as const;
export const strategies = ['rrf','weighted_rrf','weighted_score','product_distance'] as const;
export const roles = ['visual','semantic','affective','subject','region','enriched'] as const;
export const dimensions = ['appearance','clothing','actions','expression','objects'] as const;
export const subjectKinds = ['person','character','animal','object','other'] as const;
export const relationKinds = ['left_of','right_of','in_front_of','behind','near','holding','wearing','touching','looking_at','interacting_with','overlaps'] as const;
export type FeatureRequirement = Readonly<{dimension:typeof dimensions[number];tag:string}>;
export type SubjectPredicate = Readonly<{kind?:typeof subjectKinds[number];features?:readonly FeatureRequirement[]}>;
export type SubjectRequirement = SubjectPredicate & Readonly<{relation?:Readonly<{kind:typeof relationKinds[number];to:SubjectPredicate}>}>;
export type Adaptive = Readonly<{intent:typeof intents[number];strategy?:typeof strategies[number];candidate_window?:number;roles?:readonly typeof roles[number][];weights?:Readonly<Record<string,number>>;tag_hints?:readonly string[];required_tags?:readonly string[];subject?:SubjectRequirement}>;
export type SearchRequest = Readonly<{limit:number}> & (
  Readonly<{mode:'single';text:string;target:Target}> | Readonly<{mode:'multi';text:string;targets:readonly Target[]}> |
  Readonly<{mode:'adaptive';text:string;adaptive:Adaptive}> | Readonly<{mode:'image';image:StoredImageOrigin}> |
  Readonly<{mode:'hybrid';text:string;target:Target;image:StoredImageOrigin}>
);
export type Component = Readonly<{origin:string;spaceId:string;scope:string|null;metric:string|null;distance:number|null;rank:number|null;embeddingId:string|null;subjectRef:string|null;snapshotId:string|null}>;
export type Signal = Readonly<{role:string;state:string;score:number|null;rank:number|null;transform:string|null}>;
export type Assessment = Readonly<{snapshotId:string|null;rankingScore:number|null;upperBound:number|null;coverage:number|null;signals:readonly Signal[];constraints:Readonly<{tagState:string|null;subjectState:string|null;tagMatches:number|null;tagTerms:number|null;tagObservationIds:readonly string[];subjectRefs:readonly string[];relations:readonly {from:string;to:string;kind:string}[]}>|null}>;
export type TextResult = Readonly<{candidateId:string;assetId:string;revision:number;artifactId:string|null;distance:number|null;metric:string|null;fusionScore:number|null;fusionKind:string|null;components:readonly Component[];assessment:Assessment|null}>;
export type SearchSpaceUse=Readonly<{origin:string;spaceId:string;fingerprint:string|null;queryProfileId:string|null;metric:string|null;scopes:readonly string[]}>;
export type TextResultSet = Readonly<{spaceUses?:readonly SearchSpaceUse[];id:string;items:readonly TextResult[];hidden:number;fusion:string|null;rankingSource:string|null;adaptive:Readonly<{intent:string;strategy:string;version:string;unavailable:readonly string[];channels:readonly {role:string;spaceId:string|null;weight:number|null}[];unionCount:number|null;eligibleCount:number|null;candidateWindow?:number|null}>|null;reranks:readonly {id:string;status:string;profile:string|null;error:string|null;scores:readonly {candidateId:string;rank:number;score:number|null}[]}[]} >;
export interface LiveTextSearch {
  listSpaces(context?:RequestContext):Promise<readonly TextSpace[]>;
  listCatalog(context?:RequestContext):Promise<Catalog>;
  search(spaceId:string,profileId:string,text:string,limit:number,approved:boolean,context?:RequestContext):Promise<TextResultSet>;
  run(query:SearchRequest,approved:boolean,context?:RequestContext):Promise<TextResultSet>;
  rerank(id:string,profile:string,query:string,approved:boolean,context?:RequestContext):Promise<TextResultSet>;
  getSet(id:string,context?:RequestContext):Promise<TextResultSet>;
}
const finite=(v:unknown):number|null=>typeof v==='number'&&Number.isFinite(v)?v:null;
const optionalInt=(v:unknown):number|null=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?v:null;
const fraction=(v:unknown):number|null=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1?v:null;
const optionalText=(v:unknown):string|null=>typeof v==='string'?v.slice(0,2048):null;
const optionalUUID=(v:unknown):string|null=>v==null?null:uuid(v);
const strings=(v:unknown):string[]=>v==null?[]:array(v).map(string);
const distinct=<T,>(values:readonly T[]):T[]=>[...new Set(values)];
const isScope=(value:string):value is Scope=>scopes.some(s=>s===value);
export function mapCatalog(raw:unknown):Catalog {
  const value=record(raw);
  const spaces= array(value.spaces).map(v=>{
    const s=record(v);const metric=string(s.metric);
    if(!['cosine','l2','inner_product'].includes(metric))return invalidResponse();
    const members=array(s.members).map(v=>{const m=record(v);return {id:string(m.profile_id),role:string(m.role),scopes:strings(m.input_scopes).filter(isScope)};});
    const profiles=distinct(members.filter(m=>['query','both'].includes(m.role)&&m.scopes.includes('text')).map(m=>m.id));
    const documents=distinct(members.filter(m=>['document','both'].includes(m.role)).flatMap(m=>m.scopes));
    const imageOrigins=distinct(members.filter(m=>m.role==='both').flatMap(m=>m.scopes.filter((v):v is 'full'|'enriched'=>v==='full'||v==='enriched')));
    return {id:string(s.id),dimension:integer(s.dimension),metric,description:optionalText(s.description)??'',profiles,documents,imageOrigins};
  });
  return {spaces,rerankProfiles:distinct(array(value.rerank_profiles??[]).map(record).filter(r=>r.capability==='rerank').map(r=>string(r.id)))};
}
export function mapTextSpaces(raw:unknown):readonly TextSpace[]{return mapCatalog(raw).spaces.filter(s=>s.profiles.length>0);}
function mapAssessment(raw:unknown):Assessment|null{
  if(raw==null)return null;
  const a=record(raw);const c=a.constraints==null?null:record(a.constraints);
  return {snapshotId:optionalUUID(a.snapshot_id),rankingScore:fraction(a.ranking_score),upperBound:fraction(a.upper_bound),coverage:fraction(a.coverage),
    signals:array(a.signals??[]).map(v=>{const s=record(v);return {role:string(s.role),state:string(s.state),score:s.state==='measured'?fraction(s.normalized_score):null,rank:optionalInt(s.rank),transform:optionalText(s.transform)};}),
    constraints:c?{tagState:optionalText(c.tag_state),subjectState:optionalText(c.subject_state),tagMatches:optionalInt(c.tag_matches),tagTerms:optionalInt(c.tag_terms),tagObservationIds:array(c.tag_observation_ids??[]).map(uuid),subjectRefs:strings(c.matched_subject_refs),relations:array(c.matched_relations??[]).map(v=>{const r=record(v);return {from:string(r.from),to:string(r.to),kind:string(r.kind)};})}:null};
}
export function mapTextSet(raw:unknown):TextResultSet {
  const s=record(raw);
  const candidates=array(s.candidates??[]).map(v=>{
    const c=record(v);const revision=integer(c.revision);if(revision<1)return invalidResponse();
    const components=array(c.components??[]).map(v=>{const p=record(v);return {origin:string(p.origin),spaceId:string(p.space_id),scope:optionalText(p.input_scope),metric:optionalText(p.metric),distance:finite(p.distance),rank:optionalInt(p.rank),embeddingId:optionalUUID(p.embedding_id),subjectRef:optionalText(p.subject_ref),snapshotId:optionalUUID(p.snapshot_id)};});
    const primary=components.length===1?components[0]:undefined;
    return {candidateId:uuid(c.candidate_id),ordinal:integer(c.ordinal),assetId:uuid(c.asset_id),revision,artifactId:optionalUUID(c.artifact_id),distance:primary?.distance??null,metric:primary?.metric??null,components,fusionScore:finite(c.fusion_score),fusionKind:optionalText(c.fusion_score_kind),assessment:mapAssessment(c.assessment)};
  });
  const ranking=array(s.ranking??[]).map(uuid);const rank=new Map(ranking.map((id,i)=>[id,i]));
  if(new Set(candidates.map(c=>c.candidateId)).size!==candidates.length)return invalidResponse();
  // Never re-fuse or promote an omitted candidate. The backend may hide stale or unauthorized results.
  const visible=s.ranking==null?candidates:candidates.filter(c=>rank.has(c.candidateId));
  visible.sort((a,b)=>(rank.get(a.candidateId)??Number.MAX_SAFE_INTEGER)-(rank.get(b.candidateId)??Number.MAX_SAFE_INTEGER)||a.ordinal-b.ordinal);
  const a=s.adaptive==null?null:record(s.adaptive);
  const window=optionalInt(a?.candidate_window);
  const spaceUses=s.spaces==null?undefined:array(s.spaces).map(raw=>{const v=record(raw);return {origin:string(v.origin),spaceId:string(v.space_id),fingerprint:optionalText(v.space_fingerprint),queryProfileId:optionalText(v.query_profile_id),metric:optionalText(v.metric),scopes:strings(v.scopes)};});
  return {...(spaceUses?{spaceUses}:{}),id:uuid(s.id),items:visible.map(({ordinal:_ordinal,...item})=>item),hidden:integer(s.hidden_candidates??0),fusion:optionalText(s.fusion),rankingSource:optionalText(s.ranking_source),adaptive:a?{version:string(a.version),intent:string(a.intent),strategy:string(a.strategy),unavailable:strings(a.unavailable_roles),unionCount:optionalInt(a.union_count),eligibleCount:optionalInt(a.eligible_count),candidateWindow:window!==null&&window>=1&&window<=maxCandidateWindow?window:null,channels:array(a.channels??[]).map(v=>{const c=record(v);return {role:string(c.role),spaceId:optionalText(c.space_id),weight:fraction(c.weight)};})}:null,reranks:array(s.reranks??[]).map(v=>{const r=record(v);return {id:uuid(r.id),status:string(r.status),profile:optionalText(r.profile_id),error:optionalText(r.error_code),scores:array(r.scores??[]).map(v=>{const z=record(v);return {candidateId:uuid(z.candidate_id),rank:integer(z.rank),score:finite(z.score)};})};})};
}
function bad(message:string):never {throw new AppError('validation',message);}
function boundedText(text:string,max:number,required=true):string {
  const v=text.trim();if((required&&!v)||new TextEncoder().encode(v).length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v))bad('查詢文字或條件長度無效。');return v;
}
function limitOf(n:number):number{if(!Number.isSafeInteger(n)||n<1||n>100)bad('搜尋數量須介於 1 至 100。');return n;}
function targetWire(target:Target,catalog:Catalog,multi=false){
  const s=catalog.spaces.find(s=>s.id===target.spaceId);
  if(!s||!s.profiles.includes(target.profileId))bad('向量空間或查詢 Profile 已變更。');
  const selected=distinct(target.scopes);
  if((multi&&!selected.length)||selected.some(scope=>!s.documents.includes(scope)||(multi&&scope==='region')))bad('所選文件 Scope 不相容。');
  return {space_id:target.spaceId,query_profile_id:target.profileId,...(selected.length?{scopes:selected}:{})};
}
function imageWire(image:StoredImageOrigin,catalog:Catalog){
  const s=catalog.spaces.find(s=>s.id===image.spaceId);
  if(!s||!s.imageOrigins.includes(image.originScope)||image.scopes.some(v=>!s.documents.includes(v)))bad('所選空間不支援已儲存圖片向量。');
  if(!Number.isSafeInteger(image.revision)||image.revision<1)bad('需指定已儲存圖片的有效 Revision。');
  return {space_id:image.spaceId,asset_id:uuid(image.assetId),revision:image.revision,origin_scope:image.originScope,...(image.scopes.length?{scopes:distinct(image.scopes)}:{})};
}
export function parseFeatures(text:string):FeatureRequirement[]{
  const lines=text.split(/\r?\n/).map(v=>v.trim()).filter(Boolean);
  if(lines.length>8)bad('主體條件最多 8 項。');
  return lines.map(line=>{const i=line.indexOf(':');const dimension=dimensions.find(v=>v===line.slice(0,i).trim());if(i<1||!dimension)return bad('主體條件格式：dimension:tag');return {dimension,tag:boundedText(line.slice(i+1),128)};});
}
function predicateWire(p:SubjectPredicate){
  const features=p.features??[];
  if(p.kind!==undefined&&!subjectKinds.includes(p.kind)||features.length>8||(!p.kind&&!features.length))bad('主體需有類型或特徵條件。');
  return {...(p.kind?{kind:p.kind}:{}),...(features.length?{features:features.map(f=>{if(!dimensions.includes(f.dimension))bad('不支援的主體特徵維度。');return {dimension:f.dimension,tag:boundedText(f.tag,128)};})}:{})};
}
export function buildSearchRequest(query:SearchRequest,catalog:Catalog,approved:boolean):{path:string;body:unknown}{
  const top_k=limitOf(query.limit);
  if(query.mode==='image')return {path:'/v1/search/image',body:{...imageWire(query.image,catalog),top_k}};
  const local=query.mode==='adaptive'&&['tags','structured'].includes(query.adaptive.intent);
  if(!local&&(catalog.networkAI===false||catalog.networkAI===null))bad('AI 已停用或無法確認網路推論能力。');
  if(!local&&!approved)bad('請先確認本次查詢文字可送往已核准的 AI 上游。');
  if(query.mode==='adaptive'){
    const a=query.adaptive;
    if(a.candidate_window!==undefined&&!validCandidateWindow(a.candidate_window,top_k))bad('候選範圍須為整數，介於結果數量與 128 之間。');
    if(!intents.includes(a.intent)||a.strategy!==undefined&&!strategies.includes(a.strategy))bad('不支援的 Adaptive 設定。');
    const tags=(v:readonly string[]|undefined)=>{if((v?.length??0)>8)bad('每類標籤條件最多 8 項。');return distinct((v??[]).map(x=>boundedText(x,128)));};
    const required=tags(a.required_tags),hints=tags(a.tag_hints);
    if(a.intent==='tags'&&!required.length&&!hints.length)bad('本地標籤搜尋需要條件。');
    if(a.intent==='structured'&&!a.subject)bad('結構化搜尋需要主體條件。');
    if(local&&(a.roles?.length||a.weights||a.strategy&&a.strategy!=='weighted_score'))bad('本地搜尋不選擇外部向量角色或進階融合設定。');
    if(a.roles&&(a.roles.length>6||a.roles.some(r=>!roles.includes(r))||distinct(a.roles).length!==a.roles.length))bad('不支援的向量角色。');
    const weights=a.weights;
    if(weights&&(a.strategy==='rrf'||Object.entries(weights).some(([key,value])=>![...(a.roles??[]),'tag','constraint'].includes(key)||!Number.isFinite(value)||value<=0||value>1e6)))bad('權重必須對應已選角色且為正數。');
    const subject=a.subject?{...predicateWire(a.subject),...(a.subject.relation?{relation:{kind:a.subject.relation.kind,to:predicateWire(a.subject.relation.to)}}:{})}:undefined;
    if(a.subject?.relation&&!relationKinds.includes(a.subject.relation.kind))bad('不支援的關係條件。');
    const text=local?'':boundedText(query.text,2048);
    return {path:'/v1/search/text',body:{...(text?{text}:{}),top_k,adaptive:{intent:a.intent,...(a.candidate_window!==undefined?{candidate_window:a.candidate_window}:{}),...(a.strategy?{strategy:a.strategy}:{}),...(a.roles?.length?{roles:a.roles}:{}),...(weights?{weights}:{}),...(required.length?{required_tags:required}:{}),...(hints.length?{tag_hints:hints}:{}),...(subject?{subject}:{})}}};
  }
  const text=boundedText(query.text,2048);
  if(query.mode==='single')return {path:'/v1/search/text',body:{...targetWire(query.target,catalog),text,top_k}};
  if(query.mode==='hybrid')return {path:'/v1/search/hybrid',body:{text:{...targetWire(query.target,catalog),text,top_k},image:{...imageWire(query.image,catalog),top_k},top_k}};
  if(query.targets.length<2||query.targets.length>4||distinct(query.targets.map(t=>t.spaceId)).length!==query.targets.length)bad('Multi-space 需 2 至 4 個不同空間。');
  return {path:'/v1/search/text',body:{text,top_k,targets:query.targets.map(t=>targetWire(t,catalog,true))}};
}
export function createLiveTextSearch(http:JsonClient):LiveTextSearch {
  const listCatalog=async(ctx?:RequestContext):Promise<Catalog>=>{
    const [raw,status]=await Promise.all([http.get('/v1/search/spaces',undefined,ctx),http.get('/v1/system/ai',undefined,ctx).catch(()=>null)]);
    const catalog=mapCatalog(raw);
    // A registered vector member is not proof of a live provider. Prefer the
    // server-reported compatible default when present; keep exact choices.
    try{
      const st=record(status),s=record(st.search);
      const networkAI=typeof st.enabled==='boolean'?st.enabled:null;
      const space=typeof s.space_id==='string'?catalog.spaces.find(v=>v.id===s.space_id):undefined;
      const defaultQuery=networkAI===true&&s.text_query===true&&space&&typeof s.query_profile_id==='string'&&space.profiles.includes(s.query_profile_id)?{spaceId:space.id,profileId:s.query_profile_id}:undefined;
      const defaultRerank=networkAI===true&&typeof s.rerank_profile_id==='string'&&catalog.rerankProfiles.includes(s.rerank_profile_id)?s.rerank_profile_id:undefined;
      return {...catalog,networkAI,...(defaultQuery?{defaultQuery}:{}),...(defaultRerank?{defaultRerank}:{})};
    }catch{return {...catalog,networkAI:null};}
  };
  async function run(query:SearchRequest,approved:boolean,ctx?:RequestContext){
    // Local-only constraints must not depend on a provider catalog or send query text.
    const local=query.mode==='adaptive'&&['tags','structured'].includes(query.adaptive.intent);
    if(query.mode!=='image'&&!local&&!approved)bad('請先確認本次文字外傳。');
    const catalog=local?{spaces:[],rerankProfiles:[]}:await listCatalog(ctx);
    const req=buildSearchRequest(query,catalog,approved);
    return mapTextSet(record(await http.post(req.path,req.body,ctx)).candidate_set);
  }
  return {listCatalog,listSpaces:async ctx=>(await listCatalog(ctx)).spaces.filter(s=>s.profiles.length>0),
    search:(spaceId,profileId,text,limit,approved,ctx)=>run({mode:'single',target:{spaceId,profileId,scopes:[]},text,limit},approved,ctx),run,
    async rerank(id,profile,query,approved,ctx){
      if(!approved)bad('Rerank 需要另外核准文字及候選圖片的文字證據外傳。');
      const catalog=await listCatalog(ctx);if(catalog.networkAI!==true)bad('AI 狀態未確認或已停用。');if(!catalog.rerankProfiles.includes(profile))bad('Rerank Profile 不可用。');
      const setId=uuid(id),body={strategy:'text_query',profile_id:profile,query:boundedText(query,2048),with_images:false,required:false};
      const result=mapTextSet(record(await http.post(`/v1/search/sets/${setId}/rerank`,body,ctx)).candidate_set);
      if(result.id!==setId)return invalidResponse();return result;
    },
    async getSet(id,ctx){const result=mapTextSet(await http.get(`/v1/search/sets/${uuid(id)}`,undefined,ctx));if(result.id!==id)return invalidResponse();return result;}
  };
}
