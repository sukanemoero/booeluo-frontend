import { useCallback, useEffect, useRef, useState } from 'react';
import { AppError, safeError } from '../../core/errors.ts';
import { useRequest } from '../../shared/use-request.ts';
import { Notice, PageHeader } from '../../shared/ui/common.tsx';
import { CollapsibleSection, TechnicalDetails } from '../../shared/ui/Information.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import { Link } from '../../shared/navigation.tsx';
import type { LibraryAPI, DeletionController } from '../library/index.ts';
import type { CoreRegistryAPI } from '../core-registry/index.ts';
import type { ReadAssetViewer, ViewerRatingMode } from '../image-viewer/index.ts';
import { CoreSearchPanel } from './CoreSearchPanel.tsx';
import { buildSearchRequest, intents, strategies, roles, subjectKinds, relationKinds, parseFeatures } from './live.ts';
import type { Adaptive, LiveTextSearch, SearchRequest, SubjectPredicate, SubjectRequirement, Target, TextSpace, TextResultSet } from './live.ts';
import { emptyTarget, isUUID, querySpaces, resolveMultiTargets, resolveTarget, validRevision } from './presentation.ts';
import { recallWindow, searchDepths, type SearchDepth } from './search-policy.ts';
import { OriginPicker } from './OriginPicker.tsx';
import { SearchResults } from './SearchResults.tsx';
import { t } from '../../shared/text.ts';
import './search.css';

const modes = [
  { id: 'adaptive', label: '文字／條件搜尋' },
  { id: 'image', label: '以圖搜圖' },
  { id: 'hybrid', label: '圖片＋文字' },
  { id: 'single', label: '單空間' },
  { id: 'multi', label: '多空間' },
] as const;
const intentLabels: Record<Adaptive['intent'], string> = {
  auto: '自動判斷（推薦）', general: '一般語意', appearance: '外觀與服裝', mood: '意境與氛圍', visual: '視覺與構圖',
  relationship: '主體關係', comprehensive: '全面比對（所有可用角色）', tags: '本地標籤（不呼叫模型）', structured: '本地主體／結構（不呼叫模型）',
};
const depthLabels: Record<SearchDepth, string> = { fast: '快速', balanced: '平衡', deep: '深度' };
const strategyLabels: Record<typeof strategies[number], string> = {
  rrf: '排名融合 (RRF)', weighted_rrf: '加權排名融合', weighted_score: '加權證據分數', product_distance: '加權距離融合',
};

function TargetPicker({ spaces, value, onChange, multi = false }: { spaces: readonly TextSpace[]; value: Target; onChange: (v: Target) => void; multi?: boolean }) {
  const choices = querySpaces(spaces, multi);
  const space = choices.find(s => s.id === value.spaceId);
  const documents = space?.documents.filter(s => !multi || s !== 'region') ?? [];
  const stale = !space || !space.profiles.includes(value.profileId) || value.scopes.some(s => !documents.includes(s));
  return <div className="search-fields">
    <label>向量空間<select value={value.spaceId} onChange={e => onChange({ spaceId: e.target.value, profileId: '', scopes: [] })}>
      {!space && <option value={value.spaceId}>{value.spaceId ? `不可用：${value.spaceId}` : '無相容空間'}</option>}
      {choices.map(s => <option key={s.id} value={s.id}>{s.id} · {s.metric} · {s.dimension}d</option>)}
    </select></label>
    <label>查詢 Profile<select value={value.profileId} onChange={e => onChange({ ...value, profileId: e.target.value })}>
      {!space?.profiles.includes(value.profileId) && <option value={value.profileId}>{value.profileId ? `不可用：${value.profileId}` : '無相容 Profile'}</option>}
      {space?.profiles.map(p => <option key={p} value={p}>{p}</option>)}
    </select></label>
    <p className="muted small search-span">{space?.description}</p>
    <div className="button-row search-span" aria-label="文件範圍">{documents.map(s => <label className="checkbox-label" key={s}><input type="checkbox" checked={value.scopes.includes(s)} onChange={e => {
      const next = e.target.checked ? [...value.scopes, s] : value.scopes.filter(x => x !== s);
      if (next.length) onChange({ ...value, scopes: next });
    }} />{s}</label>)}</div>
    {stale && <p className="search-warning search-span">目前選擇缺少相容空間、Profile 或範圍。請重新選擇，不會自動替換已指定的值。</p>}
    <div className="search-span"><button type="button" className="button" onClick={() => onChange(emptyTarget)}>使用相容預設</button></div>
  </div>;
}

export function LiveSearchPage({ api, coreRegistry = null, personalSession = null, library, limit, location = '/search', assetViewer, ratingDisplay = 'show', deletion=null }: { api: LiveTextSearch; coreRegistry?: CoreRegistryAPI | null; personalSession?: string | null; library?: LibraryAPI; limit: number; location?: string; assetViewer?: ReadAssetViewer | null; ratingDisplay?: ViewerRatingMode; deletion?:DeletionController|null }) {
  const initial = new URL(location, 'https://frontend.invalid').searchParams;
  const candidate=initial.get('post')??'';
  const seed=/^[1-9][0-9]{0,14}$/.test(candidate)?candidate:'';
  const [useCore,chooseCore]=useState(!!coreRegistry?.runCoreSearch&&!initial.has('asset')&&!initial.has('set'));
  const catalog = useRequest(useCallback((signal: AbortSignal) => api.listCatalog({ signal }), [api]));
  const [mode, setMode] = useState<SearchRequest['mode']>(initial.has('asset') ? 'image' : 'adaptive');
  const [depth, setDepth] = useState<SearchDepth>('balanced');
  const [text, setText] = useState('');
  const [targets, setTargets] = useState<readonly Target[]>([emptyTarget, emptyTarget]);
  const [asset, setAsset] = useState(initial.get('asset') ?? '');
  const [revision, setRevision] = useState(initial.get('revision') ?? '');
  const [imageSpace, setImageSpace] = useState('');
  const [origin, setOrigin] = useState<'' | 'full' | 'enriched'>('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [originPost, setOriginPost] = useState('');
  const [intent, setIntent] = useState<Adaptive['intent']>('auto');
  const [strategy, setStrategy] = useState<Adaptive['strategy']>(undefined);
  const [selectedRoles, setRoles] = useState<readonly typeof roles[number][]>([]);
  const [weightText, setWeightText] = useState('');
  const [required, setRequired] = useState('');
  const [hints, setHints] = useState('');
  const [kind, setKind] = useState('');
  const [features, setFeatures] = useState('');
  const [relation, setRelation] = useState('');
  const [toKind, setToKind] = useState('');
  const [toFeatures, setToFeatures] = useState('');
  const [approved, setApproved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<TextResultSet | null>(null);
  const [setId, setSetId] = useState(initial.get('set') ?? '');
  const [rerankProfile, setRerankProfile] = useState('');
  const [rerankQuery, setRerankQuery] = useState('');
  const [rerankApproved, setRerankApproved] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, []);

  const spaces = catalog.data?.spaces ?? [];
  const first=targets[0]??emptyTarget;
  const declared=catalog.data?.defaultQuery;
  const singleTarget = resolveTarget(spaces,!first.spaceId&&!first.profileId&&declared?{...first,...declared}:first);
  const multiTargets = resolveMultiTargets(spaces, targets);
  const imageSpaces = spaces.filter(s => s.imageOrigins.length > 0);
  const imageSelected = imageSpace ? imageSpaces.find(s => s.id === imageSpace) : imageSpaces[0];
  const originScope = origin || imageSelected?.imageOrigins[0] || 'full';
  const local = mode === 'adaptive' && (intent === 'tags' || intent === 'structured');
  const needsApproval = mode !== 'image' && !local;
  const imageNeeded = mode === 'image' || mode === 'hybrid';
  const top = Math.min(100, Math.max(1, limit));
  const window = recallWindow(depth, top);
  const image = { assetId: asset.trim(), revision: Number(revision), spaceId: imageSpace || imageSelected?.id || '', originScope, scopes: [originScope] };
  const useTarget = (index: number, value: Target) => { setTargets(old => old.map((v, i) => i === index ? value : v)); setApproved(false); };
  const tags = (v: string) => v.trim().split(/\s+/).filter(Boolean);
  const hasSubject = Boolean(kind || features.trim() || relation);
  const hasCriteria = Boolean(required.trim() || hints.trim() || hasSubject);
  const criteriaSummary = [required.trim() ? `必要標籤 ${tags(required).length} 個` : '', hints.trim() ? `提示標籤 ${tags(hints).length} 個` : '', hasSubject ? '主體／關係條件已設定' : ''].filter(Boolean).join(' · ') || '未設定';
  const fusionSummary = [strategy ? strategyLabels[strategy] : '後端預設', selectedRoles.length ? `指定 ${selectedRoles.length} 個角色` : '', weightText.trim() ? '已指定權重' : ''].filter(Boolean).join(' · ');
  const rerankProfiles = catalog.data?.rerankProfiles ?? [];
  const reranker = rerankProfile || catalog.data?.defaultRerank || rerankProfiles[0] || '';
  const rerankReady = catalog.data?.networkAI===true && rerankProfiles.includes(reranker);

  function predicate(k: string, f: string): SubjectPredicate {
    const selected = subjectKinds.find(x => x === k);
    const terms = parseFeatures(f);
    return { ...(selected ? { kind: selected } : {}), ...(terms.length ? { features: terms } : {}) };
  }
  function build(): SearchRequest {
    if (imageNeeded && (!isUUID(asset.trim()) || !validRevision(revision))) throw new AppError('validation', '請選擇已儲存的圖片，並指定有效 Revision。');
    if (mode === 'image') return { mode, image, limit: top };
    if (mode === 'hybrid') return { mode, image, target: singleTarget, text, limit: top };
    if (mode === 'single') return { mode, target: singleTarget, text, limit: top };
    if (mode === 'multi') return { mode, targets: multiTargets, text, limit: top };
    const rel = relationKinds.find(k => k === relation);
    const subject: SubjectRequirement | undefined = hasSubject ? { ...predicate(kind, features), ...(rel ? { relation: { kind: rel, to: predicate(toKind, toFeatures) } } : {}) } : undefined;
    const weights: Record<string, number> = Object.create(null) as Record<string, number>;
    if (!local && strategy !== 'rrf' && weightText.trim()) {
      for (const term of weightText.trim().split(/\s+/)) {
        const [k, v, ...rest] = term.split(':');
        if (!k || !v || rest.length || Object.hasOwn(weights, k)) throw new AppError('validation', '權重格式應為 role:weight，每個角色只能指定一次。');
        weights[k] = Number(v);
      }
    }
    const adaptive: Adaptive = { intent, candidate_window: window, ...(!local && strategy ? { strategy } : {}), ...(!local && selectedRoles.length ? { roles: selectedRoles } : {}),
      ...(!local && Object.keys(weights).length ? { weights } : {}), ...(required.trim() ? { required_tags: tags(required) } : {}), ...(hints.trim() ? { tag_hints: tags(hints) } : {}), ...(subject ? { subject } : {}) };
    return { mode: 'adaptive', text: local ? '' : text, adaptive, limit: top };
  }
  function validate(): { request: SearchRequest | null; message: string } {
    try {
      if(!local&&catalog.phase!=='success')throw new AppError('validation','尚未確認搜尋 Catalog。');
      if(needsApproval&&catalog.data?.networkAI!==true)throw new AppError('validation','AI 已停用或尚未確認可用。');
      const request = build();
      // Pure wire validation only. Explicit consent is checked again on submit
      // and by the adapter; this does not send a request or grant approval.
      buildSearchRequest(request, catalog.data ?? { spaces: [], rerankProfiles: [] }, true);
      return { request, message: '' };
    } catch (e) { return { request: null, message: safeError(e).message }; }
  }
  const validation = validate();
  useEffect(()=>{setApproved(false);setRerankApproved(false);},[catalog.data]);
  async function execute(run: (signal: AbortSignal) => Promise<TextResultSet>, onSuccess?: () => void) {
    if (pending.current) return;
    const ctrl = new AbortController(); pending.current = ctrl;
    setBusy(true); setError(''); setApproved(false); setRerankApproved(false);
    try {
      const next = await run(ctrl.signal);
      if (pending.current === ctrl) { setResult(next); setSetId(next.id); onSuccess?.(); }
    } catch (e) {
      if (pending.current === ctrl) setError(safeError(e).message + '（未自動重送）');
    } finally {
      if (pending.current === ctrl) { pending.current = null; setBusy(false); }
    }
  }
  function search() {
    if (pending.current || !validation.request || (needsApproval && !approved)) return;
    const request = validation.request;
    void execute(signal => api.run(request, approved, { signal }), () => setRerankQuery(request.mode === 'image' || local ? '' : request.text));
  }
  function stop() {
    pending.current?.abort(); pending.current = null; setBusy(false);
    setApproved(false); setRerankApproved(false);
    setError('已停止等待；後端可能仍已執行，請勿自動重送。');
  }
  function changeMode(next: SearchRequest['mode']) {
    setMode(next); setApproved(false); setPickerOpen(false);
  }
  function clearCriteria() { setRequired(''); setHints(''); setKind(''); setFeatures(''); setRelation(''); setToKind(''); setToFeatures(''); setApproved(false); }

  const criteria = <div className="search-fields">
    <label>必要標籤（空白分隔）<input value={required} onChange={e => setRequired(e.target.value)} maxLength={1024} placeholder="white_hair purple_eyes" /></label>
    <label>提示標籤<input value={hints} onChange={e => setHints(e.target.value)} maxLength={1024} placeholder="night cityscape" /></label>
    <p className="muted small search-span">每類最多 8 個，合併後仍須符合後端條件上限。必要標籤為硬性條件；提示標籤提供排序證據。</p>
    <div className="search-span"><CollapsibleSection title="同一主體與關係" summary={hasSubject ? '已設定條件' : '未設定'} defaultOpen={intent === 'structured'}>
      <div className="search-fields">
        <label>主體類型<select value={kind} onChange={e => setKind(e.target.value)}><option value="">不限</option>{subjectKinds.map(v => <option key={v}>{v}</option>)}</select></label>
        <label>關係<select value={relation} onChange={e => setRelation(e.target.value)}><option value="">不限制</option>{relationKinds.map(v => <option key={v}>{v}</option>)}</select></label>
        <label className="search-span">主體特徵（每行 dimension:tag）<textarea rows={3} value={features} onChange={e => setFeatures(e.target.value)} placeholder={'appearance:white_hair\nappearance:red_eyes\nclothing:black_dress'} maxLength={1100} /></label>
        <p className="muted small search-span">維度：appearance、clothing、actions、expression、objects；缺少證據不算符合。</p>
        {relation && <><label>另一主體類型<select value={toKind} onChange={e => setToKind(e.target.value)}><option value="">不限</option>{subjectKinds.map(v => <option key={v}>{v}</option>)}</select></label>
          <label className="search-span">另一主體特徵<textarea rows={2} value={toFeatures} onChange={e => setToFeatures(e.target.value)} maxLength={1100} /></label></>}
      </div>
    </CollapsibleSection></div>
    {hasCriteria && <div className="search-span"><button type="button" className="button" onClick={clearCriteria}>清除條件</button></div>}
  </div>;

  return <>
    <PageHeader eyebrow="EXPLORE / SEARCH" title={t.search} description="用描述、圖片或結構條件尋找圖庫內容。系統會依已提供的搜尋能力處理。" action={<Link className="button" href="/posts">原生標籤搜尋</Link>} />
    {coreRegistry?.runCoreSearch&&<div className="toolbar">
      <label>想怎麼找？ <select value={useCore?'core':'advanced'} disabled={busy} onChange={e=>{
        chooseCore(e.target.value==='core');setApproved(false);setRerankApproved(false);
      }}><option value="core">依圖片或文字搜尋圖庫</option><option value="advanced">進階條件與既有結果</option></select></label>
    </div>}
    {useCore&&coreRegistry?.runCoreSearch ? <CoreSearchPanel coreRegistry={coreRegistry} personalSession={personalSession} limit={limit} library={library} ratingDisplay={ratingDisplay} seed={seed}/> : <>
    <form className="panel search-workspace search-refined" onSubmit={e => { e.preventDefault(); search(); }}>
      <fieldset className="search-form-fields" disabled={busy} onChange={() => setApproved(false)}>
        <legend className="sr-only">搜尋設定</legend>
        <div className="search-mode-picker" role="group" aria-label="搜尋方式">{modes.map(m => <button type="button" key={m.id} aria-pressed={mode === m.id} onClick={() => changeMode(m.id)}>{m.label}</button>)}</div>
        {mode === 'adaptive' && <div className="search-fields">
          <label>搜尋方向<select value={intent} onChange={e => { const next = intents.find(x => x === e.target.value); if (next) setIntent(next); }}>{intents.map(x => <option key={x} value={x}>{intentLabels[x]}</option>)}</select></label>
          <label>搜尋深度<select value={depth} onChange={e => { const next = searchDepths.find(x => x === e.target.value); if (next) setDepth(next); }}>{searchDepths.map(d => <option key={d} value={d}>{depthLabels[d]} · {recallWindow(d, top)} 筆／分支</option>)}</select></label>
          <p className="muted small search-span">最多顯示 {top} 筆。深度控制每個召回分支的候選範圍，後端對候選聯集重算證據；不保證更多結果或更大分差。搜尋方向與角色設定不會被深度覆寫。</p>
        </div>}
        <p className="muted small">Catalog 顯示已註冊的 Space / Profile，不保證每個歷史模型可執行。Adaptive 由後端於提交時解析目前配置；已指定的 Profile 不會自動換成新模型。</p>
        {catalog.phase === 'success'&&<button type="button" className="button small-button" onClick={()=>{setApproved(false);setRerankApproved(false);catalog.refresh();}}>重新讀取 AI Catalog</button>}
        {catalog.phase !== 'success' && !local && <p className="search-warning">向量空間尚未取得{catalog.phase === 'error' ? `：${catalog.error.message}` : ''}。<button type="button" className="button small-button" onClick={() => { setApproved(false); setRerankApproved(false); catalog.refresh(); }}>重讀 Catalog</button></p>}
        {mode !== 'image' && !local && <label className="search-query-label">想找什麼圖片？<textarea rows={3} maxLength={2048} value={text} placeholder="例如：冷色調的夜晚城市、帶有孤獨感的插畫" onChange={e => setText(e.target.value)} /></label>}
        {local && <p className="search-local-note">本地搜尋：使用現有標籤及結構化證據，不將查詢文字送往 AI 上游。</p>}
        {imageNeeded && <section className="search-origin" aria-label="來源圖片">
          <div className="search-section-head"><h3>來源圖片</h3>{library && <button className="button" type="button" aria-expanded={pickerOpen} onClick={() => setPickerOpen(v => !v)}>{pickerOpen ? '收合圖庫' : '從圖庫選擇'}</button>}</div>
          {isUUID(asset.trim()) && validRevision(revision) ? <p className="small">已指定 {originPost ? `Post #${originPost} · ` : ''}<Link className="text-link" href={`/asset/${asset.trim()}?revision=${revision}`}>{asset.trim().slice(0, 8)} · r{revision} <Icon name="arrow" /></Link></p> : <p className="muted small">選擇已關聯的圖片，或手動輸入 Asset UUID 與 Revision。</p>}
          {pickerOpen && library && <OriginPicker api={library} onClose={() => setPickerOpen(false)} onPick={post => {
            if (!post.asset) return;
            setAsset(post.asset.assetId); setRevision(post.asset.contentRevision); setOriginPost(post.ref.postId); setPickerOpen(false); setApproved(false);
          }} />}
          <CollapsibleSection title="來源識別與向量設定" summary={`${imageSelected?.id ?? (imageSpace || '無可用空間')} · ${originScope}`} defaultOpen={!library && !asset}>
            <div className="search-fields">
              <label>已儲存 Asset UUID<input value={asset} onChange={e => { setAsset(e.target.value); setOriginPost(''); }} maxLength={36} /></label>
              <label>Revision<input value={revision} inputMode="numeric" onChange={e => { setRevision(e.target.value); setOriginPost(''); }} /></label>
              <label>影像向量空間<select value={image.spaceId} onChange={e => { setImageSpace(e.target.value); setOrigin(''); }}>{!imageSelected && <option value={image.spaceId}>{image.spaceId ? `不可用：${image.spaceId}` : '無可用空間'}</option>}{imageSpaces.map(s => <option key={s.id} value={s.id}>{s.id}</option>)}</select></label>
              <label>Origin scope<select value={originScope} onChange={e => { const next = e.target.value; if (next === 'full' || next === 'enriched') setOrigin(next); }}>{!imageSelected?.imageOrigins.includes(originScope) && <option value={originScope}>不可用：{originScope}</option>}{imageSelected?.imageOrigins.map(s => <option key={s}>{s}</option>)}</select></label>
              <div className="search-span"><button className="button" type="button" onClick={() => { setImageSpace(''); setOrigin(''); setApproved(false); }}>使用相容預設</button></div>
            </div>
          </CollapsibleSection>
          <p className="muted small">只使用已儲存的向量，不上傳新圖片；是否存在有效向量由後端確認。</p>
        </section>}
        {(mode === 'single' || mode === 'hybrid') && <TechnicalDetails title="文字向量設定" summary={`${singleTarget.spaceId || '無相容空間'} · ${singleTarget.profileId || '無 Profile'} · ${singleTarget.scopes.join(', ') || '—'}`} defaultOpen={mode === 'single' || !singleTarget.spaceId}>
          <TargetPicker spaces={spaces} value={singleTarget} onChange={v => useTarget(0, v)} />
        </TechnicalDetails>}
        {mode === 'multi' && <section className="search-fields">
          <p className="small muted search-span">選擇 2–4 個不同的相容空間；多空間模式不支援 region 文件範圍。</p>
          {multiTargets.map((v, i) => <div className="search-target" key={i}><h3>空間 {i + 1}</h3><TargetPicker spaces={spaces.filter(s => s.id === v.spaceId || !multiTargets.some((other, j) => j !== i && other.spaceId === s.id))} value={v} multi onChange={next => useTarget(i, next)} /></div>)}
          <div className="button-row search-span"><button type="button" className="button" disabled={targets.length >= Math.min(4, querySpaces(spaces, true).length)} onClick={() => { setTargets(v => [...v, emptyTarget]); setApproved(false); }}>新增空間</button><button type="button" className="button" disabled={targets.length <= 2} onClick={() => { setTargets(v => v.slice(0, -1)); setApproved(false); }}>移除最後空間</button></div>
        </section>}
        {mode === 'adaptive' && (local ? criteria : <CollapsibleSection title="進階搜尋條件" summary={criteriaSummary}>{criteria}</CollapsibleSection>)}
        {mode === 'adaptive' && !local && <TechnicalDetails title="進階融合與角色" summary={fusionSummary}>
          <div className="search-fields">
            <label>排序策略<select value={strategy ?? ''} onChange={e => { const next = strategies.find(v => v === e.target.value); setStrategy(next); if (next === 'rrf') setWeightText(''); }}><option value="">後端預設</option>{strategies.map(v => <option key={v} value={v}>{strategyLabels[v]}</option>)}</select></label>
            <label>選用權重（role:weight）<input value={weightText} disabled={strategy === 'rrf'} onChange={e => setWeightText(e.target.value)} placeholder="visual:2 semantic:3" maxLength={200} /></label>
            <div className="button-row search-span">{roles.map(v => <label key={v} className="checkbox-label"><input type="checkbox" checked={selectedRoles.includes(v)} onChange={e => { const checked = e.target.checked; setRoles(old => checked ? [...old, v] : old.filter(x => x !== v)); }} />{v}</label>)}</div>
            <p className="muted small search-span">未指定角色時由後端依搜尋方向選擇。Catalog 不公開完整服務角色；指定不存在的角色會被拒絕，不會靜默替換。融合指數不等於機率。</p>
            <div className="search-span"><button className="button" type="button" onClick={() => { setStrategy(undefined); setRoles([]); setWeightText(''); setApproved(false); }}>重設融合設定</button></div>
          </div>
        </TechnicalDetails>}
      </fieldset>
      {needsApproval && <label className="checkbox-label search-consent"><input type="checkbox" checked={approved} disabled={busy || !validation.request} onChange={e => setApproved(e.target.checked)} />我確認本次查詢與條件可送往已核准的 AI 上游。</label>}
      <div className="search-controls"><div className="search-action-hint small muted">{validation.message || (needsApproval && !approved ? '請先確認本次外傳授權。' : `最多回傳 ${top} 筆結果`)}</div>
        <div className="button-row"><button type="submit" className="button primary" disabled={busy || !validation.request || (needsApproval && !approved)}><Icon name="search" />{busy ? '處理中' : '執行搜尋'}</button>{busy && <button className="button" type="button" onClick={stop}>停止等待</button>}</div>
      </div>
    </form>
    {busy && <p role="status" className="search-message">正在等待後端回應；不代表模型進度。{result ? '下方保留上次成功結果。' : ''}</p>}
    {error && <p role="alert" className="search-warning search-message">{error}{result ? ' 下方仍為上次成功取得的結果。' : ''}</p>}
    {result && <>
      <SearchResults key={result.id} result={result} busy={busy} assetViewer={assetViewer ?? null} ratingDisplay={ratingDisplay} deletion={deletion} />
      <section className="panel panel-body search-secondary">
        <CollapsibleSection title="重新排序（選用）" summary={rerankReady ? '額外比較候選文字證據，需要另行核准' : '目前未確認可用 Rerank Profile'}>
          <fieldset className="search-fields" disabled={busy || !rerankProfiles.length} onChange={() => setRerankApproved(false)}>
            <legend className="sr-only">重新排序設定</legend>
            <label>Rerank Profile<select value={reranker} onChange={e => setRerankProfile(e.target.value)}>{!rerankReady && <option value={reranker}>{reranker ? `不可用：${reranker}` : '無可用 Profile'}</option>}{rerankProfiles.map(p => <option key={p}>{p}</option>)}</select></label>
            <label>再次提供查詢文字<input maxLength={2048} value={rerankQuery} onChange={e => setRerankQuery(e.target.value)} /></label>
          </fieldset>
          <label className="checkbox-label search-consent"><input type="checkbox" checked={rerankApproved} disabled={busy || !rerankReady} onChange={e => setRerankApproved(e.target.checked)} />我另外核准查詢與候選文字證據外傳（不送圖片 bytes）。</label>
          <button type="button" className="button" disabled={busy || !rerankReady || !rerankQuery.trim() || !rerankApproved} onClick={() => void execute(signal => api.rerank(result.id, reranker, rerankQuery, rerankApproved, { signal }))}>執行重新排序</button>
        </CollapsibleSection>
      </section>
    </>}
    <section className="panel panel-body search-secondary">
      <TechnicalDetails title="讀取既有搜尋結果" summary={result ? `目前 Set：${result.id}` : '透過 Candidate Set UUID 讀取，不呼叫模型'} defaultOpen={initial.has('set')}>
        <div className="search-inline-field"><label>Set UUID<input maxLength={36} value={setId} disabled={busy} onChange={e => setSetId(e.target.value)} /></label><button type="button" className="button" disabled={busy || !isUUID(setId.trim())} onClick={() => void execute(signal => api.getSet(setId.trim(), { signal }), () => setRerankQuery(''))}>讀取既有結果</button></div>
        {result && <Link className="text-link" href={`/search?set=${result.id}`}>既有結果連結（開啟後手動讀取）<Icon name="arrow" /></Link>}
      </TechnicalDetails>
    </section>
    <Notice>排序分數與覆蓋率不是機率，原始分數可在排序證據查看。圖片預覽是後端目前授權的媒體，不是歷史 Revision 封存檔。前端不持久化查詢文字；再次開啟已存在的結果不需要重新執行模型。</Notice>
    </>}
  </>;
}
