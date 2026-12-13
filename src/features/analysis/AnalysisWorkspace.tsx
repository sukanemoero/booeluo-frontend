import { viewerConcealed, type ViewerRatingMode } from '../image-viewer/index.ts';
import { useState, type ReactNode } from 'react';
import { Badge, EmptyState, formatBytes } from '../../shared/ui/common.tsx';
import { CollapsibleSection, PropertyList, TechnicalDetails } from '../../shared/ui/Information.tsx';
import { TagChips } from '../../shared/ui/TagChips.tsx';
import { ContentRatingDetails } from '../../shared/ui/ContentRatingDetails.tsx';
import { Link } from '../../shared/navigation.tsx';
import { EntityMentions, SnapshotTags, SnapshotUnderstanding } from './ImageUnderstanding.tsx';
import { ObservationInspector } from './ObservationInspector.tsx';
import type { LiveEvidence } from './live.ts';
import type { AssetSummary, RegionSet, Comparison } from './evidence-model.ts';
import { RegionCropCard, useRegionCropSource } from './RegionCrop.tsx';
import { regionCropSource } from './region-crop.ts';
import '../../shared/ui/image-inspector.css';

const views = [{id:'overview',label:'概覽'},{id:'structure',label:'結構與主體'},{id:'mood',label:'意境'},{id:'tags',label:'標籤'},{id:'related',label:'關聯'},{id:'evidence',label:'證據與詳細資料'}] as const;
type View = typeof views[number]['id'];
const verdicts: Readonly<Record<string,string>> = { likely_same:'可能相同',likely_different:'可能不同',inconclusive:'無法確定' };
const verdictLabel = (v:string) => Object.hasOwn(verdicts,v) ? verdicts[v] ?? v : v;
function Regions({sets,asset,revision}:{sets:readonly RegionSet[];asset:AssetSummary;revision:number|null}) {
  const source = useRegionCropSource(regionCropSource(asset, revision, sets));
  return <section className="inspector-stack"><h3>局部區域</h3>{!sets.length && <p>此 Revision 沒有回報區域紀錄。</p>}{sets.map(s => <CollapsibleSection key={s.id} title={`${s.detector ?? 'Detector'} · ${s.outcome}`} summary={`${s.synthetic ? '合成測試框' : s.detected ? '偵測提議' : '未偵測'} · ${s.regions.length} 個區域`} defaultOpen={sets.length === 1}>
    {s.reason && <p>{s.reason}</p>}
    {s.width && s.height && s.width > 0 && s.height > 0 && <svg className="inspector-subject-map" viewBox={`0 0 ${s.width} ${s.height}`} role="img" aria-label="區域座標示意，非原圖疊合"><rect width={s.width} height={s.height} fill="none" stroke="currentColor" vectorEffect="non-scaling-stroke"/>{s.regions.filter(r=>r.box.x+r.box.w<=s.width!&&r.box.y+r.box.h<=s.height!).map(r=><g key={r.id}><rect x={r.box.x} y={r.box.y} width={r.box.w} height={r.box.h} fill="none" stroke="currentColor" vectorEffect="non-scaling-stroke" strokeWidth="2"/><title>{r.label}</title></g>)}</svg>}
    <p className="muted small">瀏覽器依 oriented source pixel 座標即時裁切授權原圖；預覽不等同於後端 AI Crop Artifact，不會儲存或上傳。</p>
    <div className="post-results grid">{s.regions.map(r=><RegionCropCard key={r.id} set={s} region={r} source={source}><strong>{r.label}{r.synthetic?' · synthetic':''}</strong><span className="small muted">Crop embedding：{r.embeddingStatus??'尚未提交'}</span><TechnicalDetails title="區域證據"><PropertyList items={[[ 'Region ID', r.id ],['座標',`${r.box.x}, ${r.box.y}, ${r.box.w} × ${r.box.h}`],['原始分數',`${r.scoreKind}: ${r.score??'未提供'}`]]}/></TechnicalDetails></RegionCropCard>)}</div>
    <TechnicalDetails title="區域集與主體幾何關聯"><PropertyList items={[[ 'Region set ID',s.id ],['Oriented source',`${s.width??'—'} × ${s.height??'—'}`],['Input artifact',s.inputArtifactId??'—']]}/>{s.bindings.map((b,i)=><p className="small" key={i}>{b.subjectRef} → {b.regionId} · IoU {b.iou??'—'} · snapshot {b.snapshotId} ({b.method})</p>)}</TechnicalDetails><p className="muted small">Subject Binding 為幾何關聯，不是角色辨識；crop embedding 狀態不代表獨立 Region Representation 已建立。</p>
  </CollapsibleSection>)}</section>;
}
function Comparisons({items,hidden}:{items:readonly Comparison[];hidden:number}) {
  return <section className="inspector-stack"><h3>圖片比較</h3><p className="muted small">{hidden} 筆 pair 未顯示。模型判斷與政策裁決不代表已確認身分或作品合併。</p>{!items.length && <p>沒有已取得的比較紀錄。</p>}{items.map(c=><article className="inspector-classification inspector-stack" key={c.id}><div className="inspector-heading"><Link className="text-link" href={`/asset/${c.other.assetId}?revision=${c.other.revision}`}>查看另一張圖片</Link><Badge>{c.state}</Badge></div>{c.reason&&<p>{c.reason}</p>}{c.realPersonExcluded?<p>真人比較排除，沒有身分判定。</p>:<><PropertyList items={c.judgments.map(j=>[j.dimension,verdictLabel(j.verdict)] as const)}/><TechnicalDetails title="比較依據與原始分數"><PropertyList items={[[ 'Comparison ID',c.id ],['另一 Asset / Revision',`${c.other.assetId} / ${c.other.revision}`]]}/>{c.judgments.map((j,i)=><PropertyList key={i} items={[[ '判斷維度',j.dimension ],['最終裁決',j.verdict],['模型原判斷',j.modelVerdict??'—'],['政策調整',j.adjustment??'—'],['原始分數',`${j.scoreKind??'—'} / ${j.confidence??'—'}`]]}/>)}{c.evidence.map((e,i)=><p className="small" key={i}>{e.dimension} · {e.image} · {e.relation} · {e.cue}: {e.note}</p>)}</TechnicalDetails></>}</article>)}</section>;
}
function StorageDetails({data}:{data:LiveEvidence}) {
  const a=data.asset;
  if(!a)return null;
  return <div className="inspector-stack"><PropertyList items={[[ 'Asset',a.id ],['Revision',`${data.revision} / current ${a.currentRevision}`],['Generation',a.generation],['Lifecycle',a.lifecycle],['Integrity（Asset）',a.integrity??'尚未取得'],['Snapshot',data.snapshot?.id??'尚未取得'],['Snapshot version / policy',data.snapshot?`${data.snapshot.version} / ${data.snapshot.policy}`:'未取得']]}/>
    <CollapsibleSection title="版本與儲存" summary={`${a.revisions.length} 個版本`}>{a.revisions.map(r=><p key={r.revision}><Link href={`/asset/${a.id}?revision=${r.revision}`}>Revision {r.revision}</Link> · {r.lifecycle} · {r.storageState??'未提供'} · {r.sizeBytes===null?'未提供':formatBytes(r.sizeBytes)}</p>)}</CollapsibleSection>
    <CollapsibleSection title="技術屬性">{a.measurements.filter(m=>m.revision===data.revision).map((m,i)=><div key={i}><PropertyList items={[[ 'Algorithm',m.algorithm??'—' ],['尺寸',`${m.width??'—'} × ${m.height??'—'}`],['比例 / 方向',`${m.aspect??'—'} / ${m.orientation??'—'}`]]}/><TagChips tags={m.technicalTags}/></div>)}</CollapsibleSection>
    <CollapsibleSection title="處理歷史" summary={`${a.jobs.filter(j=>j.revision===data.revision).length} 筆`}>{a.jobs.filter(j=>j.revision===data.revision).map(j=><p key={j.id}><Link href={`/jobs/${j.id}`}>{j.plan}</Link> · {j.state} · {j.createdAt??'—'}</p>)}</CollapsibleSection>
  </div>;
}
function AssetTags({data}:{data:LiveEvidence}) {
  const a=data.asset;
  return <div className="inspector-stack">{a&&<><section className="inspector-stack"><h3>目前 Booru 最後讀取的正式標籤</h3><p className="muted small">不是歷史 Revision 的封存標籤。最新正式內容仍由 Booru 持有。</p>{a.booruTags===null?<p>未取得／未授權</p>:<TagChips tags={a.booruTags} raw empty="沒有回報標籤"/>}</section><CollapsibleSection title="技術標籤提案" summary={`${a.technicalTags.length} 筆（Asset 摘要）`}>{a.technicalTags.map((t,i)=><PropertyList key={`${t.tag}:${i}`} items={[[ 'Tag',t.tag ],['Policy',t.policy??'—'],['Adopted',t.adopted===null?'未知':String(t.adopted)]]}/>)}</CollapsibleSection><CollapsibleSection title="寫回來源紀錄" summary={`${a.writebackTags.length} 筆（Asset 摘要）`}>{a.writebackTags.map((t,i)=><PropertyList key={`${t.tag}:${i}`} items={[[ 'Tag',t.tag ],['Domain',t.domain??'—'],['State',t.state??'—']]}/>)}</CollapsibleSection></>}<SnapshotTags content={data.snapshot?.content??null}/></div>;
}
export function AnalysisWorkspace({data,full=false,management,ratingDisplay='show'}:{data:LiveEvidence;full?:boolean;management:ReactNode;ratingDisplay?:ViewerRatingMode}) {
  const [view,setView]=useState<View>('overview');
  if(!data.assetId||!data.asset)return <EmptyState title="尚無 Processing 資產" description="此圖片仍可瀏覽，尚未建立可讀取的分析連結。"/>;
  const a=data.asset,rev=data.revision,current=rev===a.currentRevision;
  const media=a.media.sample??a.media.preview??a.media.original;
  const concealed=viewerConcealed({rating:data.snapshot?.content?.nsfw??null,requireRating:true},ratingDisplay);
  const inspector=<div className="image-inspector inspector-stack" data-testid="analysis-inspector">
    <div className="inspector-heading"><span><Badge>{current?'目前 Revision':'歷史 Revision'}</Badge> <span className="small">r{rev} · {a.lifecycle}</span></span>{data.snapshot&&<span className="small muted">Snapshot v{data.snapshot.version}</span>}</div>
    <p className="muted small">已提交的分析、Snapshot 及 Observation 依原 Asset Revision 和執行 Profile 追溯，不因 AI Configuration 更新而重新解釋。新 Refresh 由後端決定可用方案。</p>
    {!current&&<p role="note">歷史 Revision：目前媒體不視為此歷史版本的圖片，Refresh 已停用。</p>}
    {data.errors.map((e,i)=><p role="status" key={i}>{e}</p>)}
    {a.post&&<Link className="text-link" href={`/posts/${encodeURIComponent(a.post.instanceId)}/${a.post.postId}`}>目前關聯的 Booru Post #{a.post.postId}</Link>}
    <div className="button-row"><Link className="button" href={`/search?asset=${a.id}&revision=${rev}`}>搜尋相似圖片</Link></div>
    <ContentRatingDetails summary={data.snapshot?.content?.nsfw}/>
    <nav className="inspector-tabs" aria-label="圖片理解分頁">{views.map(v=><button type="button" key={v.id} aria-pressed={view===v.id} onClick={()=>setView(v.id)}>{v.label}</button>)}</nav>
    {(view==='overview'||view==='structure'||view==='mood')&&<SnapshotUnderstanding content={data.snapshot?.content??null} view={view}/>}
    {view==='tags'&&<AssetTags data={data}/>}
    {view==='related'&&<div className="inspector-stack"><EntityMentions content={data.snapshot?.content??null}/>{concealed?<p>依內容分級偏好遮蔽局部預覽。</p>:data.regions.value?<Regions key={`${a.id}:${rev}:${a.generation}`} sets={data.regions.value} asset={a} revision={rev}/>:<p>Regions 未取得：{data.regions.error}</p>}{data.comparisons.value?<Comparisons items={data.comparisons.value.items} hidden={data.comparisons.value.hidden}/>:<p>Comparisons 未取得：{data.comparisons.error}</p>}<p className="muted small">Backend 尚未提供完整的每 Asset、每 Space 的有效向量狀態；不從成功 Job 推定所有向量有效。</p></div>}
    {view==='evidence'&&<><StorageDetails data={data}/><ObservationInspector items={data.observations} snapshot={data.snapshot}/></>}
    <CollapsibleSection title="分析管理" summary={`Asset 外傳核准：${data.approval.value===true?'有效':data.approval.value===false?'未取得有效核准':'未確認'}`}>
      <div className="inspector-stack">{management}</div>
    </CollapsibleSection>
    <p className="muted small">瀏覽只讀取已保存資料，不觸發模型請求；模型輸出以文字呈現。</p>
  </div>;
  return full?<div className="image-workspace"><div className="image-detail-layout"><section className="image-media panel">{concealed?<p>依內容分級偏好遮蔽圖片。</p>:current&&media?<img className="live-original" src={media} alt="目前授權資產"/>:<p>{current?'尚未取得可讀取的授權圖片。':'歷史版本不顯示目前媒體。'}</p>}{!concealed&&current&&a.media.original&&<a className="button" href={a.media.original} target="_blank" rel="noreferrer">開啟原圖</a>}</section>{inspector}</div></div>:inspector;
}
