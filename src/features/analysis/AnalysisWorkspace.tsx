import { viewerConcealed, type ViewerRatingMode } from '../image-viewer/index.ts';
import { useCallback,useMemo } from 'react';
import type { ImageDetailTab } from '../../shared/ui/ImageDetail.tsx';
import { useRequest } from '../../shared/use-request.ts';
import { useRevealPending } from '../../shared/ui/coordinated-reveal.tsx';
import { Loading,OfflineState } from '../../shared/ui/common.tsx';
import { Badge, EmptyState, formatBytes } from '../../shared/ui/common.tsx';
import { CollapsibleSection, PropertyList, TechnicalDetails } from '../../shared/ui/Information.tsx';
import { TagChips } from '../../shared/ui/TagChips.tsx';
import { Link } from '../../shared/navigation.tsx';
import { EntityMentions, SnapshotTags, SnapshotUnderstanding } from './ImageUnderstanding.tsx';
import { ObservationInspector } from './ObservationInspector.tsx';
import type { LiveEvidence,LiveAnalysisRead } from './live.ts';
import type { AssetSummary, RegionSet, Comparison } from './evidence-model.ts';
import { RegionCropCard, useRegionCropSource } from './RegionCrop.tsx';
import { regionCropSource,validRegionGeometry } from './region-crop.ts';
import { annotationColor } from '../../core/image-annotation.ts';
import { AnnotationSelect,usePublishAnnotation,type AnnotationLayer } from '../../shared/ui/ImageAnnotation.tsx';
import { SubjectWorkspace } from './SubjectWorkspace.tsx';
import { RelatedImageStrip,type RelatedMediaOptions } from '../library/ui.ts';
import '../../shared/ui/image-inspector.css';

const verdicts: Readonly<Record<string,string>> = { likely_same:'可能相同',likely_different:'可能不同',inconclusive:'無法確定' };
const verdictLabel = (v:string) => Object.hasOwn(verdicts,v) ? verdicts[v] ?? v : v;
function Regions({sets,asset,revision}:{sets:readonly RegionSet[];asset:AssetSummary;revision:number|null}) {
  const url=regionCropSource(asset,revision,sets);
  const source=useRegionCropSource(url);
  const image=source.state.kind==='ready'?source.state.image:null;
  const entries=useMemo(()=>{let index=0;return sets.flatMap(set=>set.regions.map(region=>{const n=index++;return {key:set.id+':'+region.id,label:'R'+(n+1),color:annotationColor(n),box:region.box,set,region};}));},[sets]);
  const layer=useMemo<AnnotationLayer|null>(()=>url&&image?{mode:'related',source:url,size:{width:image.naturalWidth,height:image.naturalHeight},items:entries.filter(e=>e.set.width===image.naturalWidth&&e.set.height===image.naturalHeight&&validRegionGeometry(e.set,e.box)).map(({key,label,color,box})=>({key,label,color,box}))}:null,[url,image,entries]);
  usePublishAnnotation(layer&&layer.items.length?layer:null);
  if(!entries.length)return null;
  return <section className="inspector-stack"><h3>局部區域</h3>{sets.filter(s=>s.regions.length>0).map(s => <section key={s.id} className="image-result-group inspector-stack"><div className="inspector-heading"><h4>區域集 {sets.indexOf(s)+1} · {s.outcome}</h4><span className="muted small">{s.synthetic?'合成測試框':s.detected?'偵測提議':'未偵測'} · {s.regions.length} 個區域</span></div>
    {s.reason && <p>{s.reason}</p>}
    <div className="inspector-stack">{entries.filter(e=>e.set===s).map(e=><div key={e.key} data-annotation-key={e.key}><RegionCropCard set={s} region={e.region} source={source} annotation={e} selection={<><AnnotationSelect item={e}>{e.label} · {e.region.label}{e.region.synthetic?' · synthetic':''}</AnnotationSelect>{validRegionGeometry(e.set,e.box)&&<small className="annotation-coordinates" data-testid="region-coordinates">{e.box.x}, {e.box.y} · {e.box.w} × {e.box.h} px</small>}</>}>{e.region.embeddingStatus&&<span className="small muted">Crop embedding：{e.region.embeddingStatus}</span>}<TechnicalDetails title="區域證據"><PropertyList items={[[ 'Region ID',e.region.id ],['原始座標',`${e.box.x}, ${e.box.y}, ${e.box.w} × ${e.box.h}`],['原始分數',`${e.region.scoreKind}: ${e.region.score??'未提供'}`]]}/></TechnicalDetails></RegionCropCard></div>)}</div>
    <TechnicalDetails title="區域集與主體幾何關聯"><PropertyList items={[[ 'Region set ID',s.id ],['Oriented source',`${s.width??'—'} × ${s.height??'—'}`],['Input artifact',s.inputArtifactId??'—'],['Detector',s.detector??'—']]}/>{s.bindings.map((b,i)=><p className="small" key={i}>{b.subjectRef} → {b.regionId} · IoU {b.iou??'—'} · snapshot {b.snapshotId} ({b.method})</p>)}</TechnicalDetails><p className="muted small">Subject Binding 為幾何關聯，不是角色辨識；crop embedding 狀態不代表獨立 Region Representation 已建立。</p>
  </section>)}</section>;
}
function Comparisons({items,hidden,media}:{items:readonly Comparison[];hidden:number;media:RelatedMediaOptions}) {
  const links=useMemo(()=>items.map(c=>({key:c.id,assetId:c.other.assetId,revision:c.other.revision,label:c.state})),[items]);
  if(!items.length&&!hidden)return null;
  return <section className="inspector-stack"><h3>圖片比較</h3>{hidden>0&&<p className="muted small">{hidden} 筆 pair 未顯示。</p>}{items.length>0&&<p className="muted small">模型判斷與政策裁決不代表已確認身分或作品合併。</p>}{links.length>0&&<RelatedImageStrip items={links} {...media} label="圖片比較"/>}{items.map(c=><article className="inspector-classification inspector-stack" key={c.id}><div className="inspector-heading"><Link className="text-link" href={`/asset/${c.other.assetId}?revision=${c.other.revision}`}>查看另一張圖片</Link><Badge>{c.state}</Badge></div>{c.reason&&<p>{c.reason}</p>}{c.realPersonExcluded?<p>真人比較排除，沒有身分判定。</p>:<><PropertyList items={c.judgments.map(j=>[j.dimension,verdictLabel(j.verdict)] as const)}/><TechnicalDetails title="比較依據與原始分數"><PropertyList items={[[ 'Comparison ID',c.id ],['另一 Asset / Revision',`${c.other.assetId} / ${c.other.revision}`]]}/>{c.judgments.map((j,i)=><PropertyList key={i} items={[[ '判斷維度',j.dimension ],['最終裁決',j.verdict],['模型原判斷',j.modelVerdict??'—'],['政策調整',j.adjustment??'—'],['原始分數',`${j.scoreKind??'—'} / ${j.confidence??'—'}`]]}/>)}{c.evidence.map((e,i)=><p className="small" key={i}>{e.dimension} · {e.image} · {e.relation} · {e.cue}: {e.note}</p>)}</TechnicalDetails></>}</article>)}</section>;
}
function StorageDetails({data}:{data:LiveEvidence}) {
  const a=data.asset;
  if(!a)return null;
  return <div className="inspector-stack">
    <section className="image-result-group inspector-stack"><h3>版本與儲存</h3><PropertyList items={[[ 'Revision',`${data.revision} / current ${a.currentRevision}`],['Lifecycle',a.lifecycle],['Integrity（Asset）',a.integrity??'尚未取得']]}/>
      {a.revisions.length===0?<p className="small muted">未回報版本紀錄。</p>:<ul className="inspector-rows">{a.revisions.map(r=><li key={r.revision}><Link href={`/asset/${a.id}?revision=${r.revision}`}>Revision {r.revision}</Link> · {r.lifecycle} · {r.storageState??'未提供'} · {r.sizeBytes===null?'未提供':formatBytes(r.sizeBytes)}</li>)}</ul>}
      {a.post&&<Link className="text-link" href={'/posts/'+encodeURIComponent(a.post.instanceId)+'/'+encodeURIComponent(a.post.postId)}>{data.revision===a.currentRevision?'原生圖片資料':'目前關聯的 Booru Post（非此歷史版本）'}</Link>}
    </section>
    <section className="image-result-group inspector-stack"><h3>技術屬性</h3>{a.measurements.filter(m=>m.revision===data.revision).map((m,i)=><div key={i} className="inspector-stack"><PropertyList items={[[ '尺寸',`${m.width??'—'} × ${m.height??'—'}`],['比例 / 方向',`${m.aspect??'—'} / ${m.orientation??'—'}`]]}/><TagChips tags={m.technicalTags}/><TechnicalDetails title="測量來源"><p>{m.algorithm??'未提供 Algorithm'}</p></TechnicalDetails></div>)}
      {!a.measurements.some(m=>m.revision===data.revision)&&<p className="small muted">此版本未回報技術屬性。</p>}
    </section>
    <TechnicalDetails title="Asset／Snapshot 識別與版本"><PropertyList items={[[ 'Asset',a.id ],['Generation',a.generation],['Snapshot',data.snapshot?.id??'尚未取得'],['Snapshot version / policy',data.snapshot?`${data.snapshot.version} / ${data.snapshot.policy}`:'未取得']]}/></TechnicalDetails>
  </div>;
}
function AssetTags({data,nativePost}:{data:LiveEvidence;nativePost:boolean}) {
  const a=data.asset;
  return <div className="inspector-stack">{a&&<>{!nativePost&&<section className="inspector-stack"><h3>{data.revision===a.currentRevision?'正式標籤（最後讀取）':'目前 Booru 標籤（非歷史版本）'}</h3><p className="muted small">正式內容仍由 Booru 持有。</p>{a.booruTags===null?<p>未取得／未授權</p>:<TagChips tags={a.booruTags} raw empty="沒有回報標籤"/>}{data.revision===a.currentRevision&&a.post&&<Link className="text-link" href={'/posts/'+encodeURIComponent(a.post.instanceId)+'/'+encodeURIComponent(a.post.postId)}>在原生圖片資料中編輯</Link>}</section>}<CollapsibleSection title="技術標籤提案" summary={`${a.technicalTags.length} 筆（Asset 摘要）`}>{a.technicalTags.map((t,i)=><PropertyList key={`${t.tag}:${i}`} items={[[ 'Tag',t.tag ],['Policy',t.policy??'—'],['Adopted',t.adopted===null?'未知':String(t.adopted)]]}/>)}</CollapsibleSection><CollapsibleSection title="寫回來源紀錄" summary={`${a.writebackTags.length} 筆（Asset 摘要）`}>{a.writebackTags.map((t,i)=><PropertyList key={`${t.tag}:${i}`} items={[[ 'Tag',t.tag ],['Domain',t.domain??'—'],['State',t.state??'—']]}/>)}</CollapsibleSection></>}<SnapshotTags content={data.snapshot?.content??null}/></div>;
}
function EvidenceSection({api,data}:{api:LiveAnalysisRead;data:LiveEvidence}){
  const id=data.assetId!,revision=data.revision!;
  const read=useRequest(useCallback((signal:AbortSignal)=>api.readObservations(id,revision,{signal}),[api,id,revision]));
  useRevealPending(read.phase==='loading');
  return read.phase==='loading'?<Loading/>:read.phase==='error'?<OfflineState error={read.error} retry={read.refresh}/>:<ObservationInspector items={read.data} snapshot={data.snapshot}/>;
}
function RelatedSection({api,data,ratingDisplay,media}:{api:LiveAnalysisRead;data:LiveEvidence;ratingDisplay:ViewerRatingMode;media:RelatedMediaOptions}){
  const a=data.asset!,rev=data.revision!;
  const concealed=viewerConcealed({rating:data.snapshot?.content?.nsfw??null,requireRating:true},ratingDisplay);
  const read=useRequest(useCallback((signal:AbortSignal)=>api.readRelated(a.id,rev,{signal}),[api,a.id,rev]));
  useRevealPending(read.phase==='loading');
  return <div className="inspector-stack">
    {read.phase==='loading'?<Loading/>:read.phase==='error'?<OfflineState error={read.error} retry={read.refresh}/>:<>
      {concealed?<p>依內容分級偏好遮蔽局部預覽。</p>:read.data.regions.value?<Regions key={a.id+':'+rev+':'+a.generation} sets={read.data.regions.value} asset={a} revision={rev}/>:<p>Regions 未取得：{read.data.regions.error}</p>}
      {read.data.comparisons.value?<Comparisons items={read.data.comparisons.value.items} hidden={read.data.comparisons.value.hidden} media={media}/>:<p>Comparisons 未取得：{read.data.comparisons.error}</p>}
    </>}
    <EntityMentions content={data.snapshot?.content??null} omitEmpty/>
  </div>;
}
/** Content sections for the shared ImageDetail; never creates a nested tab strip. */
export function AnalysisWorkspace({api,data,tab,nativePost=false,ratingDisplay='show',relatedMedia}:{api:LiveAnalysisRead;data:LiveEvidence;tab:ImageDetailTab;nativePost?:boolean;ratingDisplay?:ViewerRatingMode;relatedMedia?:RelatedMediaOptions}){
  if(!data.assetId||!data.asset||data.revision===null)return <EmptyState title="尚無分析資產" description="仍可瀏覽圖片，尚未取得分析連結。"/>;
  const a=data.asset,rev=data.revision,content=data.snapshot?.content??null;
  const concealed=viewerConcealed({rating:content?.nsfw??null,requireRating:!nativePost},ratingDisplay);
  return <div className="inspector-stack" data-testid="analysis-inspector">
    {data.errors.map((e,i)=><p role="status" key={i}>{e}</p>)}
    {tab==='overview'&&<>
      {!nativePost&&<PropertyList items={[[ '尺寸',(()=>{const m=a.measurements.find(m=>m.revision===rev);return m?`${m.width??'—'} × ${m.height??'—'}`:'—';})()],['Revision',rev],['大小',(()=>{const size=a.revisions.find(r=>r.revision===rev)?.sizeBytes;return size==null?'未提供':formatBytes(size);})()]]}/>}
      {concealed?<p className="muted">依內容分級偏好遮蔽圖片描述及分類摘要。</p>:<SnapshotUnderstanding content={content} view="overview"/>}
    </>}
    {tab==='tags'&&<AssetTags data={data} nativePost={nativePost}/>}
    {(tab==='structure'||tab==='mood')&&(concealed?<p className="muted">依內容分級偏好遮蔽分析內容。</p>:<SnapshotUnderstanding content={content} view={tab}/>)}
    {tab==='subjects'&&(concealed?<p className="muted">依內容分級偏好遮蔽主體分析。</p>:<SubjectWorkspace asset={a} revision={rev} content={content}/>)}
    {tab==='evidence'&&<><StorageDetails data={data}/>{concealed?<p className="muted">依內容分級偏好遮蔽原始分析證據。</p>:<EvidenceSection api={api} data={data}/>}</>}
    {tab==='related'&&<RelatedSection api={api} data={data} ratingDisplay={ratingDisplay} media={relatedMedia??{readImage:null,ratingDisplay,deletion:null}}/>}
  </div>;
}
