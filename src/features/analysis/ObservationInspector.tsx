import { useState } from 'react';
import { ContentRatingDetails } from '../../shared/ui/ContentRatingDetails.tsx';
import { CollapsibleSection, PropertyList, TechnicalDetails } from '../../shared/ui/Information.tsx';
import { Badge } from '../../shared/ui/common.tsx';
import { FacetRows, Impressions, Subjects } from './ImageUnderstanding.tsx';
import { imageDimensions } from './understanding-presentation.ts';
import type { Evidence, Snapshot } from './live.ts';
function EvidenceDetail({ item }: { item: Evidence }) {
  const u = item.understanding;
  return <div className="inspector-stack"><PropertyList items={[[ 'Kind', item.kind ],['來源',`${item.source} / ${item.sourceRef}`],['Lifecycle',item.lifecycle],['Observation ID',item.id],['原始分數',`${item.scoreKind || '未提供'} / ${item.score ?? '未提供'}`]]}/>
    {item.nsfw && <ContentRatingDetails summary={item.nsfw} historical/>}
    {item.ratingEvidence && <PropertyList items={[[ 'NSFW 分類證據', item.ratingEvidence.category ],['分類來源',item.ratingEvidence.source??'未提供'],['正規化自',item.ratingEvidence.normalizedFrom??'—']]}/>}
    {item.classification && <PropertyList items={[[ '領域 / 媒材', `${item.classification.domain ?? '—'} / ${item.classification.medium ?? '—'}` ],['主體',item.classification.subjects.join(' · ') || '未提供'],['構圖',item.classification.composition ?? '未提供']]}/>}
    {u && <><PropertyList items={[[ 'Taxonomy',u.taxonomy ?? '未提供' ],['內容類型',u.contentKind ?? '未提供'],['攝影人物數量估計',u.realPersonCount ?? '未提供'],['虛構／風格化角色數量估計',u.fictionalCharacterCount ?? '未提供']]}/><CollapsibleSection title="全圖特徵" deferContent><FacetRows facets={u.facets} expected={imageDimensions} showAll/></CollapsibleSection><CollapsibleSection title="主觀印象" deferContent><Impressions understanding={u}/></CollapsibleSection><CollapsibleSection title="主體與關係" deferContent><Subjects understanding={u}/></CollapsibleSection></>}
  </div>;
}
export function ObservationInspector({ items, snapshot }: { items: readonly Evidence[]; snapshot: Snapshot | null }) {
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(20);
  const ids = new Set(snapshot?.observationIds ?? []);
  const visible = items.filter(o => (filter === 'all' || filter === o.kind) && `${o.text} ${o.source} ${o.sourceRef} ${o.lifecycle}`.toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="inspector-stack"><div className="inspector-heading"><h3>Observation 證據</h3><span className="muted small">{items.length} 筆已讀取</span></div><p className="muted small">最多 200 筆最新紀錄；Snapshot 引用不代表人工確認。未列出不代表證據不存在。</p>
    <div className="button-row"><label>種類<select value={filter} onChange={e => {setFilter(e.target.value);setShown(20);}}><option value="all">全部</option>{[...new Set(items.map(o => o.kind))].map(k => <option key={k} value={k}>{k}</option>)}</select></label><label>篩選證據<input value={query} onChange={e => {setQuery(e.target.value);setShown(20);}} maxLength={200}/></label></div>
    {!visible.length && <p className="muted">沒有符合條件的已取得紀錄。</p>}
    {visible.slice(0,shown).map(o => <article className="inspector-observation" key={o.id}><CollapsibleSection title={o.text} deferContent summary={`${o.kind} · ${o.lifecycle} · ${snapshot ? ids.has(o.id) ? 'Snapshot 引用' : '未列於引用清單' : '引用狀態未知'}`}><EvidenceDetail item={o}/></CollapsibleSection></article>)}
    {visible.length > shown && <button type="button" className="button" onClick={() => setShown(v => v + 20)}>顯示更多（還有 {visible.length-shown} 筆）</button>}
    {snapshot && <TechnicalDetails title="Snapshot 引用清單" deferContent summary={`${snapshot.observationIds.length} 筆；本次取得 ${items.filter(o => ids.has(o.id)).length} 筆`}><p className="small">{snapshot.observationIds.join(' · ') || '—'}</p></TechnicalDetails>}
    <Badge>原始模型分數僅供診斷，不是機率</Badge>
  </section>;
}
