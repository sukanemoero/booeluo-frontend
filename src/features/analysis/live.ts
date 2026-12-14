import type { PostRef, RequestContext } from '../../core/contracts.ts';
import type { ReadAssetViewer } from '../image-viewer/index.ts';
import { isRefreshPlan, type RefreshPlan } from '../../core/analysis-refresh.ts';
import { contentRatingLabel, readContentRating, readRatingTagEvidence, type ContentRatingSummary, type RatingTagEvidence } from '../../core/content-rating.ts';
import { abortIfNeeded, AppError, safeError } from '../../core/errors.ts';
import type { HttpClient, WritableJsonClient } from '../../infrastructure/http/client.ts';
import { array, integer, invalidResponse, record, string, uuid } from '../../infrastructure/http/client.ts';
import { mapUnderstanding, mapAsset, mapRegions, mapComparisons, text, words } from './evidence-model.ts';
import type { Understanding, AssetSummary, RegionSet, Comparison } from './evidence-model.ts';
import { mapSnapshot } from './snapshot-model.ts';
import type { Snapshot } from './snapshot-model.ts';
export type { Snapshot } from './snapshot-model.ts';
export type Evidence = Readonly<{ id: string; kind: string; source: string; sourceRef: string; text: string; lifecycle: string; score: number | null; scoreKind: string; understanding: Understanding|null; classification:Readonly<{domain:string|null;medium:string|null;subjects:readonly string[];composition:string|null}>|null; nsfw?: ContentRatingSummary; ratingEvidence?: RatingTagEvidence }>;
export type ReadPart<T>=Readonly<{value:T;error:null}>|Readonly<{value:null;error:string}>;
export type LiveEvidence = Readonly<{ assetId: string | null; revision: number | null; observations: readonly Evidence[]; snapshot: Snapshot|null; asset:AssetSummary|null; errors:readonly string[]; regions:ReadPart<readonly RegionSet[]>; comparisons:ReadPart<{items:readonly Comparison[];hidden:number}>; approval:ReadPart<boolean> }>;
export { refreshPlans } from '../../core/analysis-refresh.ts';
export type { RefreshPlan } from '../../core/analysis-refresh.ts';
export interface LiveAnalysisRead {
  read(ref:PostRef,context?:RequestContext):Promise<LiveEvidence>;
  readAsset(id:string,revision:number|null,context?:RequestContext,mode?:'image'|'advanced'|'full'):Promise<LiveEvidence>;
  readObservations(id:string,revision:number,context?:RequestContext):Promise<readonly Evidence[]>;
  readRelated(id:string,revision:number,context?:RequestContext):Promise<{regions:ReadPart<readonly RegionSet[]>;comparisons:ReadPart<{items:readonly Comparison[];hidden:number}>}>;
  setTransferApproval(id:string,revision:number,expectedActive:boolean,active:boolean,note:string,confirmed:boolean,context?:RequestContext):Promise<boolean>;
  refresh(id:string,revision:number,plan:RefreshPlan,key:string,approved:boolean,context?:RequestContext):Promise<{jobId:string;plan:string;revision:number}>;
}
export function mapEvidence(raw: unknown, assetId: string, revision: number): readonly Evidence[] {
  return array(record(raw).observations ?? []).map((v) => {
    const o = record(v); if (uuid(o.asset_id) !== assetId || integer(o.revision) !== revision) return invalidResponse();
    const value = record(o.value); const kind = string(o.kind);
    const candidates = [value.text, value.tag, value.label, value.caption, value.name];
    const nsfw = kind==='content_rating'||kind==='classification' ? readContentRating(value) : null;
    const ratingEvidence = kind==='tag'&&o.source_kind==='model'&&o.score_kind==='none'&&o.raw_score==null ? readRatingTagEvidence(value,value.tag) : null;
    const summary = kind==='content_rating' ? contentRatingLabel(nsfw) : candidates.find((v): v is string => typeof v === 'string') ?? (kind==='classification'?'圖片分類證據':'結構化證據');
    // Classification observations are untrusted model output, not identity facts.
    const classification=kind==='classification'?{domain:text(value.domain),medium:text(value.medium),subjects:Array.isArray(value.subjects)?words(value.subjects):[],composition:text(value.composition)}:null;
    return { id: uuid(o.id), kind, source: string(o.source_kind), sourceRef: string(o.source_ref), text: summary.slice(0,2000), lifecycle: string(o.lifecycle), score: typeof o.raw_score === 'number' && Number.isFinite(o.raw_score) ? o.raw_score : null, scoreKind: typeof o.score_kind === 'string' ? o.score_kind : '',understanding:kind==='classification'?mapUnderstanding(value):null,classification, ...(nsfw?{nsfw}:{}), ...(ratingEvidence?{ratingEvidence}:{}) };
  });
}
async function part<T>(promise:Promise<T>):Promise<ReadPart<T>> {try{return {value:await promise,error:null};}catch(e){return {value:null,error:safeError(e).message};}}
const noPart=<T,>():ReadPart<T>=>({value:null,error:'尚未取得'});
export function createLiveAnalysisRead(http: HttpClient & Partial<Pick<WritableJsonClient,'post'|'delete'>>): LiveAnalysisRead {
  const assetRead=async(id:string,ctx?:RequestContext)=>mapAsset(await http.get(`/v1/assets/${uuid(id)}`,undefined,ctx),id);
  async function approvalRead(id:string,ctx?:RequestContext):Promise<boolean>{
    try{const a=record(await http.get(`/v1/assets/${uuid(id)}/transfer-approval`,undefined,ctx));if(uuid(a.asset_id)!==id||a.scope!=='external_model'||typeof a.active!=='boolean')return invalidResponse();return a.active;}
    catch(e){if(e instanceof AppError&&e.code==='not_found')return false;throw e;}
  }
  async function readObservations(id:string,revision:number,ctx?:RequestContext){return mapEvidence(await http.get('/v1/assets/'+uuid(id)+'/observations',{revision,limit:200},ctx),id,revision);}
  async function readRelated(id:string,revision:number,ctx?:RequestContext){
    const base='/v1/assets/'+uuid(id);
    const [regions,comparisons]=await Promise.all([part(http.get(base+'/regions',{revision,limit:20},ctx).then(v=>mapRegions(v,id,revision))),part(http.get(base+'/comparisons',{limit:20},ctx).then(v=>mapComparisons(v,id,revision)))]);
    return {regions,comparisons};
  }
  async function readAsset(id:string,requested:number|null,ctx?:RequestContext,mode:'image'|'advanced'|'full'='full'):Promise<LiveEvidence>{
    const asset=await assetRead(id,ctx);const revision=requested??asset.currentRevision;
    if(!Number.isSafeInteger(revision)||revision<1||!asset.revisions.some(r=>r.revision===revision))throw new AppError('not_found','此 Revision 不在後端授權的資產中。');
    const base=`/v1/assets/${id}`;
    const [observations,snapshot,regions,comparisons,approval]=await Promise.all([
      mode==='full'?part(readObservations(id,revision,ctx)):Promise.resolve<ReadPart<readonly Evidence[]>>({value:[],error:null}),
      mode!=='advanced'?part((async()=>{try{return mapSnapshot(await http.get(`${base}/snapshot`,{revision},ctx),id,revision);}catch(e){if(e instanceof AppError&&e.code==='not_found')return null;throw e;}})()):Promise.resolve<ReadPart<Snapshot|null>>({value:null,error:null}),
      mode==='full'?part(http.get(`${base}/regions`,{revision,limit:20},ctx).then(v=>mapRegions(v,id,revision))):Promise.resolve(noPart<readonly RegionSet[]>()),
      mode==='full'?part(http.get(`${base}/comparisons`,{limit:20},ctx).then(v=>mapComparisons(v,id,revision))):Promise.resolve(noPart<{items:readonly Comparison[];hidden:number}>()),
      mode!=='image'?part(approvalRead(id,ctx)):Promise.resolve(noPart<boolean>()),
    ]);
    return {assetId:id,revision,asset,observations:observations.value??[],snapshot:snapshot.value,errors:[...(observations.error?['Observation: '+observations.error]:[]),...(snapshot.error?['Snapshot: '+snapshot.error]:[])],regions,comparisons,approval};
  }
  return {readAsset,readObservations,readRelated,async read(ref,ctx){
    if (!/^[1-9][0-9]{0,15}$/.test(ref.postId) || !Number.isSafeInteger(Number(ref.postId))) throw new AppError('validation','圖片 ID 無效。');
    const p = record(await http.get(`/v1/booru/posts/${ref.postId}`, undefined, ctx));
    if (string(p.instance_id) !== ref.instanceId || String(integer(p.id)) !== ref.postId) throw new AppError('not_found','圖片識別不一致。');
    if (p.processing == null) return {assetId:null,revision:null,observations:[],snapshot:null,asset:null,errors:[],regions:noPart(),comparisons:noPart(),approval:noPart()};
    const link=record(p.processing);return readAsset(uuid(link.asset_id),integer(link.revision),ctx);
  },async setTransferApproval(id,revision,expectedActive,active,note,confirmed,ctx){
    if(!confirmed||active===expectedActive)throw new AppError('validation','請確認此次外傳授權變更。');
    if((active&&!http.post)||(!active&&!http.delete))throw new AppError('unsupported','目前沒有外傳授權寫入 Adapter。');
    const message=note.trim();
    if(new TextEncoder().encode(message).length>512||/[\u0000-\u001f\u007f]/.test(message))throw new AppError('validation','備註須為單行，最多 512 bytes。');
    const asset=await assetRead(id,ctx);
    if(asset.currentRevision!==revision||(active&&asset.revisions.find(r=>r.revision===revision)?.storageState!=='stored'))throw new AppError('conflict','目前版本或儲存狀態已變更。');
    if(await approvalRead(id,ctx)!==expectedActive)throw new AppError('conflict','外傳核准已變更，請重新讀取。');
    const path=`/v1/assets/${uuid(id)}/transfer-approval`;
    const raw=active?await http.post!(path,{note:message},ctx):await http.delete!(path,ctx);
    try{const a=record(raw);if(uuid(a.asset_id)!==id||a.scope!=='external_model'||a.active!==active)return invalidResponse();return active;}catch{throw new AppError('acceptance_unknown','外傳核准可能已變更，請重新讀取確認。');}
  },async refresh(id,revision,plan,key,approved,ctx){
    if(!http.post)throw new AppError('unsupported','目前沒有分析寫入 Adapter。');
    if(!approved||!isRefreshPlan(plan)||!/^[A-Za-z0-9._-]{1,128}$/.test(key))throw new AppError('validation','需確認 Refresh 方案、外傳核准及請求識別碼。');
    const asset=await assetRead(id,ctx);
    if(asset.currentRevision!==revision||asset.revisions.find(r=>r.revision===revision)?.storageState!=='stored')throw new AppError('conflict','資產版本或儲存狀態已變更，請先重新讀取。');
    if(!(await approvalRead(id,ctx)))throw new AppError('forbidden','沒有有效的 Asset 外傳核准。');
    const raw=record(await http.post(`/v1/assets/${id}/analysis/refresh`,undefined,ctx,{query:{plan},idempotencyKey:key}));
    try{const a=record(raw.asset);if(uuid(a.id)!==id||integer(a.revision)!==revision||string(raw.plan_version)!==plan)return invalidResponse();return {jobId:uuid(raw.id),plan,revision};}
    catch{throw new AppError('acceptance_unknown','Refresh 可能已受理或版本已變更，請先查詢 Asset Jobs。');}
  }};
}

/** Lightweight authorized viewer read: existing asset + revision-scoped
 * snapshot, no model call, no candidate regeneration, no media request. */
export function createAssetViewerRead(http:HttpClient):ReadAssetViewer {
  return async(id,revision,key,signal)=>{
    const asset=mapAsset(await http.get('/v1/assets/'+uuid(id),undefined,{signal}),id);
    if(asset.currentRevision!==revision || asset.lifecycle!=='active' || !asset.revisions.some(r=>r.revision===revision&&r.lifecycle==='active'&&r.storageState==='stored'))throw new AppError('not_found','資產版本已過期或目前無法讀取。');
    // Optional AI information must not monopolize the bounded media read.
    // A missing/slow rating stays unknown; concealment still fails closed.
    abortIfNeeded(signal);
    const metadata=new AbortController();
    const abort=()=>metadata.abort();
    signal.addEventListener('abort',abort,{once:true});
    let timer:ReturnType<typeof setTimeout>|undefined;
    const snapshot=await (async()=>{
      try{
        return await Promise.race([
          part(http.get('/v1/assets/'+id+'/snapshot',{revision},{signal:metadata.signal}).then(v=>mapSnapshot(v,id,revision))),
          new Promise<ReadPart<Snapshot|null>>(resolve=>{timer=setTimeout(()=>{metadata.abort();resolve(noPart<Snapshot|null>());},3000);}),
        ]);
      }finally{
        if(timer!==undefined)clearTimeout(timer);
        signal.removeEventListener('abort',abort);
      }
    })();
    abortIfNeeded(signal);
    const m=asset.measurements.find(v=>v.revision===revision);
    return {key,title:asset.post?'#'+asset.post.postId:id,sample:asset.media.sample,preview:asset.media.preview,original:asset.media.original,
      rating:snapshot.value?.content?.nsfw??null,requireRating:true,post:asset.post,
      asset:{assetId:id,contentRevision:String(revision),generation:String(asset.generation)},
      details:[['Asset',id],['Revision',String(revision)],['尺寸',(m?.width??'—')+' × '+(m?.height??'—')],['Lifecycle',asset.lifecycle]],
      tags:asset.booruTags??[],caption:snapshot.value?.content?.caption?.text??null};
  };
}
