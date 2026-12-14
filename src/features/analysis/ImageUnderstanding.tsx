import { Component,useState,type ReactNode } from 'react';
import { CollapsibleSection, PropertyList, TechnicalDetails } from '../../shared/ui/Information.tsx';
import { TagChips } from '../../shared/ui/TagChips.tsx';
import { NamespacedTagChips } from '../../shared/ui/NamespacedTagChips.tsx';
import { Badge } from '../../shared/ui/common.tsx';
import type { Facet, Understanding } from './evidence-model.ts';
import type { Classification, Provenance, SnapshotContent, SnapshotTag } from './snapshot-model.ts';
import { dimensionLabel, facetStateLabel, imageDimensions, missingDimensions, subjectDimensions,subjectPosition,visibleFacets } from './understanding-presentation.ts';
const counts: Readonly<Record<string,string>> = { none: '0', one: '1', few: '2–5', many: '6 以上', unknown: '不確定' };
const impressionNames: Readonly<Record<string,string>> = { atmosphere: '氛圍', emotion: '情緒', theme: '主題', narrative: '敘事', aesthetics: '美感' };
const contentKinds: Readonly<Record<string,string>> = { scene: '場景', screenshot: '截圖', document: '文件', abstract: '抽象', mixed: '混合', unknown: '不確定' };
const label = (labels: Readonly<Record<string,string>>, value: string | null) => value === null ? '未提供' : Object.hasOwn(labels,value) ? labels[value] ?? value : value;
const shown = (v: string | number | boolean | null) => v === null ? '未提供' : String(v);
export function ProvenanceDetails({ source }: { source: Provenance }) {
  return <TechnicalDetails title="來源與觀察證據" deferContent><PropertyList items={[
    ['來源', source.sourceKind], ['Source ref', source.sourceRef], ['Observation ID', source.observationId],
  ]} /></TechnicalDetails>;
}
/** Keep explicit negative/unknown states in the diagnostic evidence view only. */
export function FacetRows({ facets, expected, showAll = false }: { facets: readonly Facet[]; expected: readonly string[]; showAll?: boolean }) {
  const rows = showAll ? facets : visibleFacets(facets);
  const missing = showAll ? missingDimensions(facets, expected) : [];
  if (!rows.length && !missing.length) return null;
  return <div className="inspector-stack">
    {rows.length > 0 && <ul className="inspector-facets">{rows.map((f,i) => {
      const tags = showAll ? f.tags : f.tags.filter(tag => tag.trim().length > 0);
      return <li key={`${f.dimension}:${i}`} data-facet-state={f.state} data-facet-dimension={f.dimension}><div className="inspector-heading"><strong>{dimensionLabel(f.dimension)}</strong><Badge>{facetStateLabel[f.state]}</Badge></div>{tags.length > 0 && <TagChips tags={tags} />}</li>;
    })}</ul>}
    {!!missing.length && <p className="muted small">未提供維度：{missing.map(dimensionLabel).join('、')}。未提供不等於未見。</p>}
  </div>;
}
export function Impressions({ understanding }: { understanding: Understanding }) {
  return <section className="inspector-stack"><p className="muted small">模型對圖片氛圍、情緒及敘事的主觀解讀；不代表人物心理狀態或機率。</p>
    {!understanding.impressions.length && <p className="muted">未提供主觀印象。</p>}
    {understanding.impressions.map((item,i) => <article className="inspector-impression" key={`${item.kind}:${i}`}><h3>{label(impressionNames,item.kind)}</h3><TagChips tags={item.tags} /><p>{item.description ?? '未提供敘述'}</p>{item.evidenceTags.length>0&&<div className="inspector-stack image-supporting-cues"><span className="muted small">支持線索</span><TagChips tags={item.evidenceTags}/></div>}</article>)}
  </section>;
}
/** A fixed square of ordinary CSS boxes; no SVG sizing or text layout. */
function SubjectPositionMap({subjects}:{subjects:Understanding['subjects']}){
  const positioned=subjects.flatMap(s=>{const box=subjectPosition(s.box);return box?[{id:s.id,box}]:[];});
  if(!positioned.length)return null;
  return <div className="inspector-subject-map" role="img" aria-label="主體位置提議，正規化座標，非原圖疊合" data-testid="subject-position-map">
    {positioned.map(({id,box})=><div key={id} className="inspector-subject-box" style={{left:box.left+'%',top:box.top+'%',width:box.width+'%',height:box.height+'%'}}><span>{id}</span></div>)}
  </div>;
}
/** A render error in one classification subsection must not poison the
 * enclosing Image Detail boundary or prevent selecting another tab. */
class StructureRenderBoundary extends Component<{children:ReactNode},{failed:boolean}>{
  override state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  override render(){
    return this.state.failed?<section className="inspector-stack" role="alert">
      <p>此區塊顯示失敗，其他圖片資訊仍可使用。</p>
      <button type="button" className="button small-button" onClick={()=>this.setState({failed:false})}>重試顯示</button>
    </section>:this.props.children;
  }
}
export function Subjects({ understanding: u }: { understanding: Understanding }) {
  return <section className="inspector-stack"><p>主體涵蓋狀態：{u.coverage ?? '未提供'} · {u.subjects.length} 筆提議</p>
    <StructureRenderBoundary><SubjectPositionMap subjects={u.subjects}/></StructureRenderBoundary>
    {u.subjects.map(s => <section key={s.id} className="image-result-group inspector-stack"><div className="inspector-heading"><h4>{s.id} · {s.kind}</h4><span className="small muted">{subjectPosition(s.box)?'有位置提議':'未定位'}</span></div><FacetRows facets={s.facets} expected={subjectDimensions} showAll/><TechnicalDetails title="位置座標"><p>{s.box?.join(', ') ?? '未定位'}</p></TechnicalDetails></section>)}
    {!!u.relations.length && <section><h3>可見關係</h3><ul className="inspector-rows">{u.relations.map((r,i) => <li key={i}>{r.from} → {r.kind} → {r.to}</li>)}</ul></section>}
    <p className="muted small">主體 ID 僅在該分類 Observation 有效。位置圖為正規化座標提議，非 detector 結果、原圖疊合或已確認身分。</p>
    <TechnicalDetails title="主體分析版本"><PropertyList items={[[ 'Taxonomy', u.subjectTaxonomy ?? '未提供' ],['Input artifact',u.subjectInputArtifactId ?? '未提供']]} /></TechnicalDetails>
  </section>;
}
function ClassificationSummary({ item }: { item: Classification }) {
  const u = item.understanding;
  return <div className="inspector-stack"><PropertyList items={[
    ['內容類型', u ? label(contentKinds,u.contentKind) : '未提供'], ['領域 / 媒材', `${item.domain ?? '未提供'} / ${item.medium ?? '未提供'}`], ['主體概述', item.subjects.join(' · ') || '未提供'], ['構圖', item.composition ?? '未提供'],
    ...(u ? [['攝影人物數量估計', label(counts,u.realPersonCount)], ['虛構／風格化角色數量估計', label(counts,u.fictionalCharacterCount)]] as const : []),
  ]} />
    {u && <><TagChips tags={u.facets.filter(f => f.state === 'present' && ['subjects','place','color_lighting','style'].includes(f.dimension)).flatMap(f => f.tags)} empty="未提供摘要特徵"/><TagChips tags={u.impressions.flatMap(i => i.tags)} empty="未提供意境關鍵詞"/><p className="muted small">以上為該來源的模型觀察及印象摘要。</p></>}
    <ProvenanceDetails source={item}/>
  </div>;
}
export type UnderstandingView = 'overview' | 'structure' | 'mood';
export function SnapshotUnderstanding({ content, view,showCaption=true }: { content: SnapshotContent | null; view: UnderstandingView;showCaption?:boolean }) {
  if (!content) return <p>尚未取得 Snapshot 內容；可在證據與詳細資料分頁查看已取得的 Observation，不會將其自動視為採用結果。</p>;
  return <div className="inspector-stack" data-testid="snapshot-understanding">
    {view === 'overview' && showCaption && <section className="inspector-stack"><h3>採用的圖片描述</h3>{content.caption ? <><p className="inspector-caption">{content.caption.text}</p><ProvenanceDetails source={content.caption}/></> : <p className="muted">未回報採用的描述。</p>}</section>}
    {content.classifications === null ? <p className="muted">未回報分類列表。</p> : !content.classifications.length ? <p className="muted">Snapshot 沒有分類紀錄。</p> : content.classifications.map((c,i) => <section className="inspector-classification inspector-stack" key={`${c.observationId}:${i}`}><div className="inspector-heading"><h3>{view === 'overview' ? '圖片摘要' : view === 'structure' ? '結構' : '意境'}{content.classifications!.length > 1 ? ` · 來源 ${i+1}` : ''}</h3><span className="muted small">{c.sourceKind}</span></div>
      {view === 'overview' ? <ClassificationSummary item={c}/> : c.understanding ? view === 'mood' ? <Impressions understanding={c.understanding}/> : <><StructureRenderBoundary>{visibleFacets(c.understanding.facets).length > 0 ? <><h4>全圖特徵</h4><FacetRows facets={c.understanding.facets} expected={imageDimensions}/></> : <p className="muted small">沒有可顯示的全圖特徵。</p>}</StructureRenderBoundary><TechnicalDetails title="分類版本"><p>{c.understanding.taxonomy ?? '未提供'}</p></TechnicalDetails></> : <p className="muted">此分類來源沒有多維度理解資料。</p>}
      {view !== 'overview' && <ProvenanceDetails source={c}/>}
    </section>)}
  </div>;
}
const EVIDENCE_PAGE=24;
function TagEvidence({tag:t}:{tag:SnapshotTag}){
  const [limit,setLimit]=useState(EVIDENCE_PAGE);
  return <div className="inspector-stack">{t.evidence.slice(0,limit).map((e,j) => <PropertyList key={`${e.observationId}:${j}`} items={[[ 'Observation',e.observationId ],['來源',`${e.sourceKind} / ${e.sourceRef}`],['Score kind / raw',`${shown(e.scoreKind)} / ${shown(e.rawScore)}`],['Independent / Passes',`${shown(e.independent)} / ${shown(e.passes)}`], ...(e.ratingEvidence ? [['NSFW 分類', e.ratingEvidence.category], ['分類來源', e.ratingEvidence.source ?? '未提供'], ['正規化自', e.ratingEvidence.normalizedFrom ?? '—']] as const : [])]}/>)}
    {t.evidence.length>limit&&<button type="button" className="button small-button" onClick={()=>setLimit(n=>n+EVIDENCE_PAGE)}>顯示更多來源（還有 {t.evidence.length-limit} 筆）</button>}
  </div>;
}
function TagEvidenceList({tags}:{tags:readonly SnapshotTag[]}){
  const [limit,setLimit]=useState(EVIDENCE_PAGE);
  return <div className="inspector-stack" data-testid="snapshot-tag-evidence-list"><ul className="inspector-rows">
    {tags.slice(0,limit).map((t,i)=><li key={t.namespace+':'+t.tag+':'+i}><CollapsibleSection title={t.tag} summary={t.namespace+' · '+t.state+' · '+t.evidence.length+' 筆證據'} deferContent><TagEvidence tag={t}/></CollapsibleSection></li>)}
  </ul>{tags.length>limit&&<button type="button" className="button small-button" onClick={()=>setLimit(n=>n+EVIDENCE_PAGE)}>顯示更多標籤來源（還有 {tags.length-limit} 個）</button>}</div>;
}
function TagSection({ title, tags, note }: { title: string; tags: readonly SnapshotTag[] | null; note: string }) {
  const [limit,setLimit]=useState(120);
  return <section className="inspector-stack"><div className="inspector-heading"><h3>{title}</h3><span className="muted small">{tags?.length ?? '未知'}</span></div><p className="muted small">{note}</p>
    {tags === null ? <p>未回報。</p> : <><NamespacedTagChips tags={tags.slice(0,limit)}/>
      {tags.length>limit&&<button type="button" className="button small-button" onClick={()=>setLimit(n=>n+120)}>顯示更多標籤（還有 {tags.length-limit} 個）</button>}
      {!!tags.length&&<CollapsibleSection title="逐標籤狀態與來源" deferContent><TagEvidenceList tags={tags}/></CollapsibleSection>}
    </>}
  </section>;
}
export function SnapshotTags({ content }: { content: SnapshotContent | null }) {
  if (!content) return <p className="muted">尚未取得 Snapshot 標籤內容。</p>;
  return <div className="inspector-stack"><TagSection title="Snapshot 已採用" tags={content.tags} note="融合結果，不等於 Booru 正式標籤或已寫回。"/><TagSection title="AI／其他候選標籤" tags={content.candidates} note="候選仍需依後端政策處理；不能當成正式 Tag。"/><CollapsibleSection title="已抑制標籤" deferContent summary={`${content.suppressed?.length ?? '未知'} 筆`}><TagSection title="抑制紀錄" tags={content.suppressed} note="保留政策及人工拒絕等來源紀錄。"/></CollapsibleSection></div>;
}
export function EntityMentions({ content,omitEmpty=false }: { content: SnapshotContent | null;omitEmpty?:boolean }) {
  const entities = content?.entities;
  if(omitEmpty&&!entities?.length)return null;
  return <section className="inspector-stack"><h3>實體關聯</h3><p className="muted small">以下為 Snapshot 的實體提及與狀態；候選不代表已確認角色身分、作品或合併。</p>{entities == null ? <p>尚未取得實體資料。</p> : entities.length ? entities.map((e,i) => <CollapsibleSection key={`${e.nodeId ?? e.anonymousKey ?? e.name}:${i}`} title={e.name ?? '匿名實體'} summary={`${e.type} · ${e.namespace} · ${e.state}`}><PropertyList items={[[ 'Node ID',e.nodeId ?? '未提供' ],['Anonymous key',e.anonymousKey ?? '未提供'],['Observation IDs',e.observationIds.join(' · ') || '未提供'],['Ambiguous candidates',e.ambiguous.join(' · ') || '—']]}/></CollapsibleSection>) : <p>沒有回報實體關聯。</p>}</section>;
}
