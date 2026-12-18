import { apiPath } from '../../infrastructure/http/client.ts';
import { ThumbnailImage } from '../../shared/ui/ThumbnailImage.tsx';
import { useCallback, useRef, useState } from 'react';
import { EmptyState, Badge } from '../../shared/ui/common.tsx';
import { CollapsibleSection, PropertyList, TechnicalDetails } from '../../shared/ui/Information.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import { Link } from '../../shared/navigation.tsx';
import type { TextResult, TextResultSet } from './live.ts';
import { presentResult, rawNumber } from './presentation.ts';
import { FloatingImageViewer, useImageViewer } from '../image-viewer/ui.ts';
import { DeletionControls, useDeletionRecords } from '../library/ui.ts';
import { deletionVisibility, type DeletionController } from '../library/index.ts';
import type { ReadAssetViewer, ViewerCollection, ViewerRatingMode, ViewerEntry } from '../image-viewer/index.ts';

const roleLabels: Readonly<Record<string, string>> = { visual: '視覺', semantic: '語意', affective: '意境', subject: '主體', region: '局部', enriched: '圖文整合', tag: '標籤', constraint: '結構條件' };
const roleLabel = (role: string) => Object.hasOwn(roleLabels, role) ? roleLabels[role] ?? role : role;
const coverageLabels = { complete: '證據完整', partial: '部分證據', none: '無已測證據', unknown: '覆蓋未知' } as const;

function ResultPreview({ item, concealed }: { item: TextResult; concealed: boolean }) {
  return <div className="post-placeholder thumbnail-frame">{concealed ? <span role="status" className="muted small">搜尋結果未附分級；開啟後重新查證。</span> : <ThumbnailImage className="live-thumbnail" loading="lazy" decoding="async" referrerPolicy="no-referrer" alt="目前授權的 Asset 縮圖" sources={[apiPath(`/v1/assets/${item.assetId}/media/preview`),apiPath(`/v1/assets/${item.assetId}/media/sample`)]} scope={item.assetId+':'+item.revision} observation={item} fallback={<Icon name="image"/>}/>}</div>;
}

function ResultEvidence({ item, result }: { item: TextResult; result: TextResultSet }) {
  const a = item.assessment;
  return <div className="search-evidence-stack">
    <PropertyList items={[
      ['Candidate ID', item.candidateId], ['Asset / Revision', `${item.assetId} / r${item.revision}`], ['Artifact ID', item.artifactId ?? '未提供'],
      ['排序來源', result.rankingSource ?? '未提供'], ['Fusion kind / score', `${item.fusionKind ?? '未提供'} / ${rawNumber(item.fusionScore)}`],
      ['原始距離 / Metric', `${rawNumber(item.distance)} / ${item.metric ?? '未提供（多維或未回報）'}`],
    ]} />
    {a && <section><h3>檢索評估</h3><PropertyList items={[
      ['保守排序分數', rawNumber(a.rankingScore)], ['樂觀上界', rawNumber(a.upperBound)], ['已測證據覆蓋', rawNumber(a.coverage)], ['Snapshot ID', a.snapshotId ?? '未提供'],
    ]} />
      <p className="muted small">保守分數包含缺失訊號的不確定性；未測量不代表內容不符合。此分數不一定是重新排序所使用的分數，也不是機率。</p>
      <ul className="search-evidence-rows">{a.signals.map((s, i) => <li key={`${s.role}:${i}`}><strong>{roleLabel(s.role)} ({s.role})</strong><PropertyList items={[
        ['狀態', s.state === 'missing' ? '缺少證據' : s.state], ['正規化分數', rawNumber(s.score)], ['Rank', rawNumber(s.rank)], ['Transform', s.transform ?? '未提供'],
      ]} /></li>)}</ul>
      {a.constraints && <CollapsibleSection title="條件與對應證據" defaultOpen><PropertyList items={[
        ['Tag', `${a.constraints.tagState ?? 'unknown'} (${a.constraints.tagMatches ?? '—'}/${a.constraints.tagTerms ?? '—'})`],
        ['Subject', a.constraints.subjectState ?? 'unknown'], ['Subject refs', a.constraints.subjectRefs.join(', ') || '—'],
        ['Tag observations', a.constraints.tagObservationIds.join(', ') || '—'], ['Relations', a.constraints.relations.map(r => `${r.from} → ${r.kind} → ${r.to}`).join('; ') || '—'],
      ]} /></CollapsibleSection>}
    </section>}
    <section><h3>原始向量證據</h3>{item.components.length === 0 ? <p className="small muted">未回報向量元件。</p> : item.components.map((c, i) => <CollapsibleSection key={`${c.embeddingId ?? c.spaceId}:${i}`} title={`${c.origin} · ${c.spaceId}`} summary={`${c.scope ?? '—'} · ${c.metric ?? 'distance'} ${rawNumber(c.distance)} · rank ${c.rank ?? '—'}`}>
      <PropertyList items={[
        ['Scope / Metric', `${c.scope ?? '—'} / ${c.metric ?? '—'}`], ['Distance', rawNumber(c.distance)], ['Rank (backend)', rawNumber(c.rank)],
        ['Embedding ID', c.embeddingId ?? '未提供'], ['Subject ref', c.subjectRef ?? '未提供'], ['Snapshot ID', c.snapshotId ?? '未提供'],
      ]} />
    </CollapsibleSection>)}</section>
    {result.reranks.some(r => r.scores.some(s => s.candidateId === item.candidateId)) && <section><h3>重新排序證據</h3>{result.reranks.flatMap(r => r.scores.filter(s => s.candidateId === item.candidateId).map(s => <PropertyList key={r.id} items={[
      ['Rerank run', r.id], ['狀態 / Profile', `${r.status} / ${r.profile ?? '—'}`], ['Rank', rawNumber(s.rank)], ['原始分數', rawNumber(s.score)], ['錯誤代碼', r.error ?? '—'],
    ]} />))}</section>}
  </div>;
}

export function SearchResults({ result, busy, assetViewer = null, ratingDisplay = 'show', deletion=null }: { result: TextResultSet; busy: boolean; assetViewer?: ReadAssetViewer | null; ratingDisplay?: ViewerRatingMode;deletion?:DeletionController|null }) {
  const viewer=useImageViewer();
  const deleted=useDeletionRecords(deletion);
  const visibility=useCallback((entry:ViewerEntry)=>deletionVisibility(deleted,entry.post,entry.assetId),[deleted]);
  const visibleItems=result.items.filter(item=>deletionVisibility(deleted,null,item.assetId)!=='deleted');
  const source:ViewerCollection|null=assetViewer?{label:'Candidate Set · '+result.id,previous:null,next:null,items:visibleItems.map(item=>({
    key:item.candidateId,assetId:item.assetId,title:item.assetId+' / r'+item.revision,href:'/asset/'+item.assetId+'?revision='+item.revision,
    read:signal=>assetViewer(item.assetId,item.revision,item.candidateId,signal)
  }))}:null;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const selected = result.items.find(item => item.candidateId === selectedId);
  const reranked = result.rankingSource?.startsWith('rerank:') ?? false;
  const adaptive = result.adaptive;
  function inspect(id: string) {
    if (!dialog.current || dialog.current.open) return;
    setSelectedId(id);
    dialog.current.showModal();
  }
  return <section className="panel gallery-panel search-results" aria-label="搜尋結果">
    <div className="search-results-heading">
      <div className="search-section-head"><h2>搜尋結果</h2><span className="muted small">{visibleItems.length} 筆可見{result.hidden > 0 ? ` · ${result.hidden} 筆不可見或失效` : ''}</span></div>
      <p className="small muted">{reranked ? '後端重新排序' : result.rankingSource === 'retrieval' ? '後端檢索排序' : '依後端回傳順序'}；# 為目前可見結果的順序。排序指數為後端 Adaptive 保守分數的整數表示，不是相關機率，也不跨搜尋策略比較。</p>
      {adaptive && <div className="search-result-summary"><span>已使用：{adaptive.channels.map(c => roleLabel(c.role)).join('、') || '未回報'}</span>{adaptive.candidateWindow != null && <span>候選範圍 {adaptive.candidateWindow} / 分支</span>}</div>}
      {!!adaptive?.unavailable.length && <p className="search-warning" role="note">未提供的角色：{adaptive.unavailable.map(roleLabel).join('、')}。結果只代表已取得的證據。</p>}
      {result.reranks.map(r => <p className="small" key={r.id}>重新排序：{r.status}{r.error ? ` · ${r.error}` : ''}</p>)}
      <TechnicalDetails title="搜尋與排序細節" summary={result.fusion ?? '未回報融合方式'}>
        <PropertyList items={[
          ['Candidate Set', result.id], ['排序來源', result.rankingSource ?? '未提供'], ['Fusion', result.fusion ?? '未提供'],
          ...(adaptive ? [
            ['Intent', adaptive.intent], ['Strategy', adaptive.strategy], ['Policy version', adaptive.version], ['每分支候選範圍', rawNumber(adaptive.candidateWindow)],
            ['候選聯集 / 符合條件', `${rawNumber(adaptive.unionCount)} / ${rawNumber(adaptive.eligibleCount)}`],
          ] as const : []),
        ]} />
        {adaptive?.channels.map(c => <p className="small" key={c.role}>{c.role} · {c.spaceId ?? 'local'} · weight {rawNumber(c.weight)}</p>)}
        {result.spaceUses?.map((s,i)=><CollapsibleSection key={`${s.spaceId}:${i}`} title={`Execution Space · ${s.origin}`} summary={s.spaceId}><PropertyList items={[[ 'Space',s.spaceId ],['Fingerprint',s.fingerprint??'未回報'],['Query Execution Profile',s.queryProfileId??'未回報'],['Metric',s.metric??'未回報'],['Scopes',s.scopes.join(', ')||'未回報']]}/></CollapsibleSection>)}
        {result.reranks.map(r => <CollapsibleSection key={r.id} title={`Rerank · ${r.status}`} summary={`${r.profile ?? '—'} · ${r.error ?? ''}`}>
          <p className="small">Run {r.id}</p>{r.scores.map(s => <p className="small" key={s.candidateId}>{s.candidateId} · rank {s.rank} · {rawNumber(s.score)}</p>)}
        </CollapsibleSection>)}
      </TechnicalDetails>
    </div>
    {visibleItems.length === 0 ? <EmptyState title="沒有符合的可見結果" description="可調整搜尋條件，或擴大候選範圍；未提供的證據不代表不符合。" /> : <div className="post-results grid search-result-grid" data-thumbnail-navigation="primary">
      {visibleItems.map((item, i) => {
        const score = presentResult(result, item);
        return <article className="post-card search-result-card" key={item.candidateId}>
          <Link data-thumbnail-target="" href={`/asset/${item.assetId}?revision=${item.revision}`} aria-label={`開啟搜尋結果 ${i + 1} 的圖片`} data-viewer-key={item.candidateId} onClick={e=>{if(source)viewer.open(e,source,item.candidateId);}}>
            <ResultPreview key={`${item.assetId}:${item.revision}`} item={item} concealed={ratingDisplay!=='show'||deletionVisibility(deleted,null,item.assetId)==='blocked'} />
          </Link>
          <div className="search-card-summary"><strong className="search-rank">#{i + 1}</strong>{score.index !== null && <span className="search-index" aria-label={`排序指數 ${score.index}，滿分 100，非機率`}><strong>{score.index}</strong><span>/100</span></span>}</div>
          {item.assessment && score.coverage !== 'complete' && <Badge>{coverageLabels[score.coverage]}</Badge>}
          <div className="search-card-actions"><button className="button small-button" type="button" aria-haspopup="dialog" aria-label={`查看搜尋結果 ${i + 1} 的排序證據`} disabled={busy} onClick={() => inspect(item.candidateId)}>排序證據</button><span className="muted small" title={`${item.assetId} / r${item.revision}`}>r{item.revision}</span></div>
        </article>;
      })}
    </div>}
    {viewer.session&&<FloatingImageViewer session={viewer.session} ratingDisplay={ratingDisplay} onClose={viewer.close} onDetail={viewer.openDetail} visibility={visibility} actions={image=><DeletionControls key={image.key} controller={deletion} target={image.post?{ref:image.post,asset:image.asset}:null}/>}/>}
    <dialog className="search-evidence-dialog" ref={dialog} aria-label="排序證據" onClose={() => setSelectedId(null)}>
      <div className="search-section-head"><h2>排序證據</h2><button type="button" className="button" onClick={() => dialog.current?.close()}>關閉</button></div>
      {selected ? <ResultEvidence item={selected} result={result} /> : <p>未取得目前候選資料。</p>}
    </dialog>
  </section>;
}
