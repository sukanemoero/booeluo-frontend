import { classifyUploadEligibility, uploadEligibilityLabel } from './eligibility.ts';
import { CoreAnalysisPanel } from './CoreAnalysisPanel.tsx';
import type { CoreAnalysisBatch } from './core-analysis.ts';
import { useQueueListMotion } from './list-motion.ts';
import { MotionImage } from '../../shared/ui/MotionImage.tsx';
import { useThumbnailSource } from '../../shared/ui/ThumbnailImage.tsx';
import { memo, useCallback, useDeferredValue, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { t } from '../../shared/text.ts';
import { Badge, EmptyState, formatBytes, Notice, PageHeader, Loading, OfflineState } from '../../shared/ui/common.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import { Link } from '../../shared/navigation.tsx';
import type { UploadConfig } from './config.ts';
import type { FileDescriptor, QueueItem, UploadQueuePort } from './queue.ts';
import type { UploadAPI, UploadReceipt } from './contract.ts';
import { canClearQueueItem, queueRemovalReason } from './removal-policy.ts';
import { matchingLocalReceipt, readReceiptJobs, receiptDisplay, receiptJobFinished, type ReadReceiptJob, type UploadDisplayItem } from './receipt-view.ts';
import { isUploadPlan, planSelectable, preferredUploadPlan, storagePlan, usesAI, uploadPlanVersions, type UploadPlan, type UploadPlanCatalog } from '../../core/upload-plans.ts';
import { useRequest } from '../../shared/use-request.ts';
import { uploadTracks, processingTracks, type Track } from './progress.ts';
import { CollapsibleSection, CompactToolbar, PropertyList, SummaryStrip, TechnicalDetails, WrappingTabs } from '../../shared/ui/Information.tsx';
import { useUploadRowMotion } from './row-motion.ts';
import './submission.css';
import { viewerConcealed, type ReadAssetViewer, type ViewerImage, type ViewerRatingMode } from '../image-viewer/index.ts';
import { deletionVisibility, type DeletionController } from '../library/index.ts';
import { useDeletionRecords } from '../library/ui.ts';
const labels: Record<string, string> = { awaiting_confirmation: '待確認送出', local_queued: '等待上傳', paused: '已暫停', blocked: '受阻', client_rejected: '本機規則拒絕', canceled: '已取消', transferring: '傳輸中', transferred: '已傳送', transfer_failed: '傳輸未確認', unknown: '尚未確認', not_accepted: '未受理', acceptance_unknown: '受理結果未知', staged: '已受理', not_checked: '尚未檢查', pending: '等待處理', scanning: '掃描中', validating: '驗證中', passed: '已通過', rejected: '已拒絕', not_started: '尚未開始', queued: '排隊中', running: '處理中', retry_wait: '等待重試', needs_reconciliation: '待對帳', duplicate: '圖片已存在', stored: '已儲存', failed: '失敗', disabled: '已停用', partial: '部分完成', succeeded: '已完成', superseded: '已取代', cancel_requested: '取消確認中' };
const label = (value: string) => labels[value] ?? value;
const issue = (item: UploadDisplayItem) => item.acceptance === 'acceptance_unknown' || item.storageUncertain === true || ['receipt_unknown','job_unknown','job_blocked','rejected'].includes(item.cancellation ?? '') || ['blocked','client_rejected','transfer_failed'].includes(item.transfer) || ['blocked','rejected'].includes(item.security) || ['failed','needs_reconciliation'].includes(item.ingestion) || ['failed','blocked','partial'].includes(item.ai) || item.jobState === 'failed' || item.outcome === 'partial' || item.followState === 'unavailable';
type QueueFilter = 'all' | 'draft' | 'active' | 'stored' | 'issues';
const queueFilters = [{id:'all',label:'全部'},{id:'draft',label:'待確認'},{id:'active',label:'進行中'},{id:'stored',label:'已儲存／完成'},{id:'issues',label:'需注意'}] as const;
function matchesQueueFilter(item: UploadDisplayItem, filter: QueueFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'draft') return item.transfer === 'awaiting_confirmation';
  if (filter === 'issues') return issue(item);
  if (filter === 'stored') return item.ingestion === 'stored' || item.exactReused === true || item.ingestion === 'duplicate' || item.jobState === 'succeeded';
  // Independent dimensions may overlap: a stored image can still be processing.
  return ['local_queued','paused','transferring'].includes(item.transfer) ||
    ['pending','scanning','validating'].includes(item.security) ||
    ['queued','running','retry_wait'].includes(item.ingestion) ||
    ['queued','running','retry_wait'].includes(item.ai) ||
    ['pending','queued','running','retry_wait','cancel_requested'].includes(item.jobState ?? '');
}
const planNames: Readonly<Record<UploadPlan, string>> = { 'p1-storage-v2': '僅儲存與 Metadata', 'p2-semantic-v3': '基礎 AI 分析', 'p2-semantic-v4': '語意與氛圍', 'p2-semantic-v5': '細粒度分析', 'p2-semantic-v6': '細粒度分析＋獨立 NSFW' };
const cancelReason = (queue: UploadQueuePort, item: QueueItem): string | null => queue.cancellationReason ? queue.cancellationReason(item.id) : '取消功能尚未提供。';
const retryable = (item: QueueItem) => !item.cancellation && ['blocked','transfer_failed'].includes(item.transfer);
const cancelLabels: Record<string,string> = { receipt_pending:'查證受理中',receipt_unknown:'受理結果仍未知',job_waiting:'等待取消工作',job_sending:'提出取消中',job_pending:'已提出取消，等待後端',job_unknown:'取消結果未知',job_blocked:'工作取消受阻',confirmed:'已確認取消',finished:'工作已結束',rejected:'取消請求被拒絕' };
export function UploadPage({ analysisBatch, queue, api, config, analysisEnabled, planCatalog = null, readReceiptJob, readImage=null, ratingDisplay='show', deletion=null }: { analysisBatch?: CoreAnalysisBatch | null; api: UploadAPI; queue: UploadQueuePort; config: UploadConfig; analysisEnabled: boolean; planCatalog?: UploadPlanCatalog | null; readReceiptJob?: ReadReceiptJob; readImage?: ReadAssetViewer|null|undefined; ratingDisplay?:ViewerRatingMode; deletion?:DeletionController|null }) {
  const snapshot = useSyncExternalStore(queue.subscribe, queue.getSnapshot);
  const [tags, setTags] = useState(''); const [source, setSource] = useState('');
  const [analyze, setAnalyze] = useState(false); // Offline metadata only.
  const [selectedPlan, setSelectedPlan] = useState<UploadPlan | null>(null);
  const [approval, setApproval] = useState<{ plan: UploadPlan; draftKey: string } | null>(null);
  const [writebackOptOut, setWritebackOptOut] = useState(false);
  const approvalInput = useRef<HTMLInputElement>(null);
  const live = queue.mode === 'live';
  const [notice, setNotice] = useState(''); const [filter, setFilter] = useState<QueueFilter>('all');
  // Keep selection urgent. React may interrupt expensive list rendering for a
  // newer filter; there is no fixed delay or queue of outdated tab actions.
  const deferredFilter = useDeferredValue(filter);
  const [historyOpen, setHistoryOpen] = useState(true);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [cancelTargets, setCancelTargets] = useState<readonly string[] | null>(null);
  const [retryTargets, setRetryTargets] = useState<readonly string[] | null>(null);
  const [dragging, setDragging] = useState(false); const input = useRef<HTMLInputElement>(null);
  const coreStorageOnly = api.admission === 'core-storage-only';
  const disabled = coreStorageOnly && api.admissionDisabled?.() === true;
  // The legacy Backend plan catalog is not authoritative for Core ingestion.
  const effectiveCatalog = coreStorageOnly ? null : planCatalog;
  const effectiveAnalysis = analysisEnabled && !coreStorageOnly;
  const plan = coreStorageOnly ? storagePlan : selectedPlan ?? preferredUploadPlan(effectiveCatalog, effectiveAnalysis);
  const planAllowed = planSelectable(effectiveCatalog, plan, effectiveAnalysis);
  const needsApproval = usesAI(plan);
  const draftIds = snapshot.items.filter(item => item.transfer === 'awaiting_confirmation').map(item => item.id);
  const draftKey = draftIds.join(',');
  const approved = !!draftKey && approval?.plan === plan && approval.draftKey === draftKey && planAllowed;
  useEffect(() => { setApproval(null); }, [draftKey, plan, planAllowed]);
  function confirm() {
    if (disabled) return;
    if (!live) { queue.start(); return; }
    const result = queue.confirm?.(draftIds, { tags: '', source: '', analyze: needsApproval, plan, externalTransferApproved: approved, writebackOptOut: !coreStorageOnly && writebackOptOut }, effectiveCatalog, effectiveAnalysis);
    if (!result || result.reason) {
      setNotice(result?.reason === 'approval_required' ? '請先確認本批圖片及衍生資料可外傳；已選檔案會保留。' : result?.reason === 'plan_required' ? '處理方案目前不可用；已選檔案會保留。' : '待確認檔案已變更，請重新確認。');
      if (result?.reason === 'approval_required') approvalInput.current?.focus();
      return;
    }
    setApproval(null);
    setNotice('已確認送出 ' + result.confirmed + ' 個項目。');
    return result.confirmed === draftIds.length;
  }
  function add(files: FileList | null) {
    if (!files || disabled) return;
    const descriptors: FileDescriptor[] = [];
    const count = Math.min(files.length, config.maxFilesPerBatch);
    for (let index = 0; index < count; index++) { const file = files.item(index); if (file) descriptors.push(live ? file : { name: file.name, size: file.size, type: file.type, lastModified: file.lastModified }); }
    const result = queue.add(descriptors, live ? { tags: '', source: '', analyze: false } : { tags, source, analyze: analysisEnabled && analyze });
    setNotice(`${t.selected} ${result.added}; ${t.omitted} ${files.length - result.added}`);
    if (live) setApproval(null);
  }
  const selectRow = useCallback((id: string, checked: boolean) => setSelected(old => {
    const next = new Set(old);
    if (checked) next.add(id); else next.delete(id);
    return next;
  }), []);
  const cancelRow = useCallback((id: string) => setCancelTargets([id]), []);
  const retryRow = useCallback((id: string) => setRetryTargets([id]), []);
  const canStart = live ? !disabled && draftIds.length > 0 && !!queue.confirm && planAllowed : !snapshot.paused && snapshot.items.some((item) => ['local_queued','blocked'].includes(item.transfer));
  const cancelableItems = snapshot.items.filter(item => cancelReason(queue, item) === null);
  const visibleIds = new Set(snapshot.items.filter(item => matchesQueueFilter(item, deferredFilter)).map(item => item.id));
  const visibleSelectedCancelable = cancelableItems.filter(item => selected.has(item.id) && visibleIds.has(item.id));
  const hiddenSelectedCancelable = cancelableItems.filter(item => selected.has(item.id) && !visibleIds.has(item.id));
  const selectedCancelable = cancelableItems.filter(item => selected.has(item.id));
  const retryItems = snapshot.items.filter(retryable);
  const visibleRetryItems = retryItems.filter(item => visibleIds.has(item.id));
  function executeCancel() {
    if (!cancelTargets) return;
    const ids = cancelTargets;
    setCancelTargets(null);
    if (queue.cancelMany) queue.cancelMany(ids); else for (const id of ids) queue.cancel(id);
    setSelected(new Set());
  }
  const transferring = snapshot.items.filter((i) => i.transfer === 'transferring').length;
  const accepted = snapshot.items.filter((i) => i.acceptance === 'staged').length;
  const stored = snapshot.items.filter((i) => i.ingestion === 'stored').length;
  return <>
    <PageHeader eyebrow="LIBRARY / UPLOAD" title={t.upload} description={t.uploadDescription} action={<Badge tone={live ? 'neutral' : 'offline'}>{live ? 'LIVE / 本機' : t.offline}</Badge>} />
    <section className="panel upload-operation"><div className="upload-top upload-top-compact">
      {disabled ? (
        <div className="dropzone dropzone-disabled" role="status" data-testid="upload-disabled-notice">
          <h2><Icon name="shield" /> 直接上傳已停用</h2>
          <p>此部署已關閉 Core 直接上傳功能，目前不接受從瀏覽器新增圖片；您仍可在下方查閱既有的上傳收據與工作進度。</p>
          <div className="button-row">
            <Link className="button" href="/posts">前往圖庫</Link>
            <Link className="text-link" href="/system">查看系統狀態<Icon name="arrow" /></Link>
          </div>
        </div>
      ) : (
        <div className={`dropzone${dragging ? ' is-dragging' : ''}`} onDragEnter={(event) => { event.preventDefault(); setDragging(true); }} onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; }} onDragLeave={(event) => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false); }} onDrop={(event) => { event.preventDefault(); setDragging(false); add(event.dataTransfer.files); }}>
          <h2><Icon name="upload" /> {t.drop}</h2>
          <p role="status">{live ? '確認前不傳送；未經安全檢查不顯示縮圖。' : t.dropHelp}</p>
          <button className="button primary" onClick={() => input.current?.click()}>{t.selectFiles}</button>
          <small>PNG / JPEG · {formatBytes(live ? Math.min(config.maxFileBytes, coreStorageOnly ? 67108864 : 16777216) : config.maxFileBytes)} / file · {config.maxFilesPerBatch} / batch</small>
          <input ref={input} className="sr-only" tabIndex={-1} type="file" aria-label={t.selectFiles} accept={config.allowedExtensions.join(',')} multiple onChange={(event) => { add(event.target.files); event.target.value = ''; }} />
        </div>
      )}
      <section className="upload-options">
        <p className="eyebrow">{live?'UPLOAD PLAN':'METADATA'}</p>
        {!live&&<><label>{t.tagsOptional}<input value={tags} maxLength={500} onChange={(e) => setTags(e.target.value)} placeholder="landscape, illustration" /></label>
        <label>{t.sourceOptional}<input value={source} maxLength={1000} onChange={(e) => setSource(e.target.value)} placeholder="https://..." /></label></>}
        {live && coreStorageOnly ? (
          disabled ? <>
            <strong>目前上傳政策：已停用直接入庫</strong>
            <p className="muted small">此環境已關閉 Core 直接上傳。既有圖片的分析與管理請由圖庫或 AI Profiles 進行。</p>
            <div><Link className="text-link" href="/ai-providers/profiles">管理 AI Profiles<Icon name="arrow" /></Link></div>
          </> : <>
            <label htmlFor="upload-processing-plan">處理方案</label>
            <select id="upload-processing-plan" value={storagePlan} disabled>
              <option value={storagePlan}>Core · 僅安全儲存</option>
            </select>
            <p className="muted small" role="status">預設只會驗證並發佈圖片。{analysisBatch && '如需分析，請在下方選擇「上傳後套用 Profile」。'} <Link className="text-link" href="/ai-providers/profiles">管理 AI Profiles<Icon name="arrow" /></Link></p>
            <p className="muted small">僅儲存不會將圖片送往 AI Provider。安全掃描及解碼由 Core 執行。</p>
          </>
        ) : live ? <>
          <label htmlFor="upload-processing-plan">處理方案</label><select id="upload-processing-plan" value={plan} onChange={(e) => { if (isUploadPlan(e.target.value)) { setSelectedPlan(e.target.value); setApproval(null); } }}>
            {uploadPlanVersions.filter((v) => !usesAI(v) || analysisEnabled || v === plan).map((v) => <option key={v} value={v} disabled={!planSelectable(planCatalog, v, analysisEnabled)}>{planNames[v]}{planSelectable(planCatalog, v, analysisEnabled) ? '' : ' · 不可用'}</option>)}
          </select>
          {!planCatalog && <p className="muted small">尚未取得方案目錄；只允許嘗試安全儲存方案。<Link href="/system">查看系統狀態</Link></p>}
          {!planAllowed && <p className="muted small" role="status">{planCatalog?.plans.find((p) => p.version === plan)?.reason || '未確認可用或已停用。'} <Link href="/system">查看系統狀態</Link></p>}
          {needsApproval && <>
            <label className="checkbox-label"><input type="checkbox" checked={writebackOptOut} onChange={(e) => setWritebackOptOut(e.target.checked)} />本批不允許自動寫回 AI 標籤</label>
            <p className="muted small">未勾選代表沿用全域政策，不保證會寫回；選擇不寫回不影響 AI 分析。</p>
          </>}
          <p className="muted small">確認後固定本批方案及授權；不代表後端已受理。</p>
          <TechnicalDetails animated title="方案識別與限制" summary={plan}><p className="small">上傳暫不支援標籤與來源修改。Managed AI 在首個 Admission 準備時固定整批 Execution Plan；重試沿用原 Batch，不切換最新配置。</p><p className="small">{uploadPlanVersions.map(v=>`${planNames[v]}: ${v}`).join(' · ')}</p><p className="small muted">方案可用性由後端目錄、安全與預算政策決定。</p></TechnicalDetails>
        </> : analysisEnabled && <label className="checkbox-label"><input type="checkbox" checked={analyze} onChange={(e) => setAnalyze(e.target.checked)} />{t.aiOption}</label>}
      </section>
    </div>
      {live && coreStorageOnly && analysisBatch && !disabled && <CoreAnalysisPanel batch={analysisBatch} drafts={draftIds}
        canUpload={canStart} confirmUpload={() => confirm() === true}
        published={snapshot.items.flatMap(i => i.post?.instanceId === 'core' && i.ingestion === 'stored' ? [i.post.postId] : [])} />}
      {live && (!disabled || draftIds.length > 0) && <section className="upload-submit-bar" aria-label="本批確認送出">
        <div className="upload-submit-summary">
          <strong>本批送出（全部待確認）：<span>{draftIds.length}</span> 張</strong>
          <small>{coreStorageOnly ? 'Core · 僅安全儲存' : planNames[plan]}{!planAllowed ? ' · 方案不可用' : ''} · 送出對象為全部待確認檔案（與佇列勾選取消無關）</small>
        </div>
        <div className="upload-submit-actions">
          {needsApproval && <label className={'upload-submit-consent' + (approved ? ' is-approved' : '') + (!planAllowed || !draftKey ? ' is-unavailable' : '')}>
            <input ref={approvalInput} type="checkbox" checked={approved} disabled={!planAllowed || !draftKey} onChange={(e) => { if (e.target.checked) setSelectedPlan(plan); setApproval(e.target.checked ? { plan, draftKey } : null); }} />
            <span className="upload-submit-consent-copy">
              <strong>我已確認本批 AI 外傳授權</strong>
              <small>已逐張確認圖片及其衍生資料可送往已核准的 AI 上游；每批與方案變更均須重新確認。</small>
            </span>
          </label>}
          <button type="button" className="button primary upload-submit-button" disabled={!canStart} onClick={confirm}><Icon name="upload" />{coreStorageOnly && analysisBatch ? '僅上傳儲存' : '確認送出'}</button>
        </div>
        <p className="upload-submit-notice small" aria-live="polite">{notice}</p>
      </section>}
    </section>
    <section className="panel queue-panel upload-unified-queue">
      {live&&coreStorageOnly&&draftIds.length>0&&<section className="panel-body" aria-label="上傳資格">
        <strong>上傳前檢查</strong><p>僅檢查大小。儲存後仍需通過掃描、授權與分析資格查證。</p>
        <ul>{snapshot.items.filter(i=>i.transfer==='awaiting_confirmation').map(i=><li key={i.id}>
          {i.name} · {i.size==null?'大小待查證':uploadEligibilityLabel(classifyUploadEligibility(i.size,Math.min(config.maxFileBytes,67108864)))}
        </li>)}</ul></section>}
      <div className="panel-header"><div className="section-title"><h2>{t.queue}</h2><span className="count-chip" title="本機項目數">{snapshot.items.length} 本機</span>{snapshot.items.length > 0 && <span className="upload-selection-count" aria-live="polite">管理佇列已勾選 {visibleSelectedCancelable.length} 項（僅用於取消，不影響本批送出）{hiddenSelectedCancelable.length > 0 ? `（另有 ${hiddenSelectedCancelable.length} 項不在目前篩選）` : ''}</span>}</div>
        {snapshot.items.length > 0 && <CompactToolbar label="本機佇列操作">
          <button className="button small-button" disabled={snapshot.items.length === 0} onClick={() => queue.setPaused(!snapshot.paused)}>{snapshot.paused ? t.resume : t.pause}</button>
          <button className="button small-button" disabled={selected.size === 0} onClick={() => setSelected(new Set())}>清除勾選</button>
          <button className="button small-button" disabled={!visibleSelectedCancelable.length} onClick={()=>setCancelTargets(visibleSelectedCancelable.map(item=>item.id))}>取消選取的上傳</button>
          {hiddenSelectedCancelable.length > 0 && <button className="button small-button" onClick={()=>setCancelTargets(selectedCancelable.map(item=>item.id))}>連同隱藏共取消 {selectedCancelable.length} 項</button>}
          <button className="button small-button" disabled={!cancelableItems.length} onClick={()=>setCancelTargets(cancelableItems.map(item=>item.id))}>取消全部</button>
          <button className="button small-button" disabled={snapshot.paused || !visibleRetryItems.length} onClick={()=>setRetryTargets(visibleRetryItems.map(item=>item.id))}>重試目前篩選結果</button>
          <button className="button small-button" disabled={!snapshot.items.some(canClearQueueItem)} onClick={() => queue.clearInactive()}>清除已結束／失敗項目</button>
          {!live && <button className="button primary small-button" disabled={!canStart} onClick={confirm}>{t.start}</button>}
        </CompactToolbar>}
      </div>
      {cancelTargets && <section className="operations-confirm" aria-label="確認取消"><p>取消選定的 {cancelTargets.length} 個項目，不會刪除已儲存圖片。未支援或已結束的工作會略過；受理不明時只查證、不重傳。</p><div className="button-row"><button className="button primary" onClick={executeCancel}>確認取消</button><button className="button" onClick={()=>setCancelTargets(null)}>返回</button></div></section>}
      {retryTargets && <section className="operations-confirm" aria-label="確認重試"><p>查證 {retryTargets.length} 個項目的收據，沿用原方案及識別碼。{coreStorageOnly?'受理不明的項目只會查詢，確認未受理的項目才會重傳。':''}</p><div className="button-row"><button className="button primary" onClick={()=>{for(const id of retryTargets)queue.retry(id);setRetryTargets(null);}}>確認重試</button><button className="button" onClick={()=>setRetryTargets(null)}>返回</button></div></section>}
      {live && snapshot.items.length > 0 && <div className="upload-batch"><SummaryStrip label="本批上傳摘要" items={[{id:'drafts',label:'待確認',value:draftIds.length},{id:'transferring',label:'傳輸中',value:transferring},{id:'accepted',label:'已受理',value:accepted},{id:'stored',label:'已儲存',value:stored},{id:'issues',label:'需注意',value:snapshot.items.filter(issue).length}]}/><small className="muted">已受理、已儲存與 AI 完成是不同狀態；不合併成虛構的總進度。</small></div>}
      <div className="queue-subheader"><WrappingTabs animated label="佇列篩選" items={queueFilters} selected={filter} onSelect={setFilter}/>
        {live && <button type="button" className="button small-button" aria-expanded={historyOpen} aria-controls="upload-history-section" onClick={()=>setHistoryOpen(v=>!v)}>{historyOpen?'收合後端收據':'展開後端收據'}</button>}
      </div>
      {live && <PipelineLegend/>}
      {!live && <p className="small" aria-live="polite">{notice}</p>}
      <div className="upload-filter-results" aria-busy={filter !== deferredFilter}>
        <UploadQueueRows snapshot={snapshot} queue={queue} api={api} filter={deferredFilter} historyOpen={historyOpen}
          readReceiptJob={readReceiptJob} readImage={readImage} ratingDisplay={ratingDisplay} deletion={deletion} selected={selected}
          onSelect={selectRow} onCancel={cancelRow} onRetry={retryRow}/>
      </div>
      <span className="sr-only" role="status">{filter !== deferredFilter ? '正在更新篩選結果' : ''}</span>
      <div className="panel-footer muted small">{live ? '重新整理會失去未受理的本機檔案；已受理工作可由收據及任務頁找回。清除列表不會刪除圖片。' : t.queueNote}</div>
    </section>
    <Notice>{t.safetyNote}</Notice>
  </>;
}
/** Memoized boundary lets urgent tab changes skip rendering the old list.
 * Always pass the actual queue snapshot so live changes and pause/cancel
 * capabilities remain authoritative even when the filter render is deferred. */
const UploadQueueRows = memo(function UploadQueueRows({ snapshot, queue, api, filter, historyOpen, readReceiptJob, readImage, ratingDisplay, deletion, selected, onSelect, onCancel, onRetry }: {
  snapshot: ReturnType<UploadQueuePort['getSnapshot']>; queue: UploadQueuePort; api: UploadAPI;
  filter: QueueFilter; historyOpen: boolean; readReceiptJob: ReadReceiptJob | undefined;
  readImage?: ReadAssetViewer|null|undefined; ratingDisplay: ViewerRatingMode; deletion: DeletionController | null; selected: ReadonlySet<string>;
  onSelect: (id: string, checked: boolean) => void; onCancel: (id: string) => void; onRetry: (id: string) => void;
}) {
  const live = queue.mode === 'live';
  const visible = snapshot.items.filter(item => matchesQueueFilter(item, filter));
  const listRef=useQueueListMotion(live||visible.length>0);
  if (!live && !visible.length) return <EmptyState icon="upload" title={t.queueEmpty} description={t.queueNote}/>;
  return <ul ref={listRef} className="upload-items">
    {visible.map(item => <UploadRow key={item.id} item={item} queue={queue} readImage={readImage} ratingDisplay={ratingDisplay} deletion={deletion}
      selected={selected.has(item.id)} onSelect={checked=>onSelect(item.id, checked)} onCancel={()=>onCancel(item.id)} onRetry={()=>onRetry(item.id)}/>)}
    {live && !visible.length && <li className="upload-source-note muted small">目前篩選沒有本機項目。</li>}
    {live && historyOpen && <ReceiptHistory api={api} items={snapshot.items} readJob={readReceiptJob} filter={filter} readImage={readImage} ratingDisplay={ratingDisplay} deletion={deletion}/>}
  </ul>;
});

const trackLabels = { waiting: '等待', active: '進行中', done: '完成', warning: '需注意', failed: '失敗', disabled: '已停用或取消', unknown: '尚未確認' };
function TrackBar({ track }: { track: Track }) {
  const description = `${track.label}：${label(track.raw)}${track.percent === undefined ? '' : ` · ${track.percent}%`}`;
  return <div className={`process-track track-${track.state}${track.percent === 100 && track.state === 'active' ? ' track-awaiting' : ''}`} tabIndex={0} title={description} aria-label={description}>
    {track.percent === undefined ? <span className="process-fill" aria-hidden="true" /> : <progress max={100} value={track.percent} aria-label={description} />}
    <span className="process-tooltip" aria-hidden="true">{description}</span>
  </div>;
}
function stepProgressSummary(item: UploadDisplayItem): string | null {
  if (item.progress) return `已終止 ${item.progress.completed}/${item.progress.known} 步驟${item.progress.expansionFinal ? '' : '（仍可能展開）'}`;
  return item.steps?.length ? `已觀測 ${item.steps.length} 個步驟` : null;
}

function UploadProgress({ item, expanded }: { item: UploadDisplayItem; expanded: boolean }) {
  const stages = uploadTracks(item);
  const steps = processingTracks(item);
  const stale = item.followState === 'unavailable';
  return <div className={`upload-pipeline upload-row-pipeline${stale ? ' pipeline-stale' : ''}`}>
    <div className="pipeline-main" role="group" aria-label="傳輸、受理、安全檢查、儲存、AI 分析">
      {stages.map(track => <TrackBar key={track.id} track={track} />)}
    </div>
    {expanded && <div className="pipeline-stage-labels" aria-hidden="true">{stages.map(track => <span key={track.id}>{track.label}</span>)}</div>}
    <div className="pipeline-steps" role="group" aria-label={steps.length ? '已觀測的後端處理步驟' : '尚無已觀測的後端步驟'}>
      {steps.length ? steps.map(track => <TrackBar key={track.id} track={track} />) : <span className="pipeline-steps-empty" title="尚無已觀測的後端步驟" aria-hidden="true"/>}
    </div>
    {expanded && <span className="upload-step-summary">{stepProgressSummary(item) ?? '尚無已觀測的後端步驟'}{stale ? ' · 上次觀測' : ''}</span>}
  </div>;
}
function PipelineLegend() {
  return <details className="pipeline-legend"><summary>進度圖例</summary><div className="pipeline-legend-items">{Object.entries(trackLabels).map(([state, text]) => <span key={state}><span className={`legend-swatch track-${state}`} />{text}</span>)}</div><p className="muted small">粗線依序為傳輸、受理、安全檢查、儲存、AI 分析；細線對應各個已觀測的後端步驟，可能隨動態分支增加。灰色空細線表示尚無步驟資料。指向或聚焦可查看狀態；已終止包含失敗與取消，不是成功率。只有傳輸使用真實百分比。</p></details>;
}
type RowNote = readonly [string, string];

function UploadRow({ item, queue, selected, onSelect, onCancel, onRetry, readImage, ratingDisplay, deletion }: { item: QueueItem; queue: UploadQueuePort; selected: boolean; onSelect: (checked:boolean)=>void; onCancel: ()=>void; onRetry: ()=>void; readImage?:ReadAssetViewer|null|undefined; ratingDisplay:ViewerRatingMode; deletion:DeletionController|null }) {
  const unavailable = cancelReason(queue, item);
  const removal = queueRemovalReason(item);
  const canRetry = retryable(item);
  const paused = queue.getSnapshot().paused;
  const actionNotes: RowNote[] = [];
  if (unavailable) actionNotes.push(['無法取消', unavailable]);
  if (removal) actionNotes.push(['無法移除', removal]);
  if (canRetry && paused) actionNotes.push(['無法重試', '佇列已暫停，請先繼續佇列。']);
  return <UploadRowView item={item} live={queue.mode === 'live'} readImage={readImage} ratingDisplay={ratingDisplay} deletion={deletion} actionNotes={actionNotes}
    selection={<label className="upload-row-selection" title={unavailable ?? (selected ? '取消選取' : '選取項目')}>
      <input className="upload-row-select" type="checkbox" aria-label={'選取 '+item.name} checked={selected && !unavailable} disabled={!!unavailable} onChange={e=>onSelect(e.target.checked)}/>
      <span className="upload-selection-indicator" aria-hidden="true"/>
    </label>}
    controls={<>
      {canRetry && !paused && <button type="button" className="button small-button" aria-label={t.retry+' '+item.name} onClick={onRetry}>{item.acceptance==='acceptance_unknown'?'查證收據':t.retry}</button>}
      {!unavailable && <button type="button" className="button small-button" onClick={onCancel}>{t.cancel}</button>}
      {item.cancellation && ['receipt_unknown','job_blocked','job_unknown','job_pending'].includes(item.cancellation) && <button type="button" className="button small-button" onClick={()=>queue.recheckCancellation?.(item.id)}>重新查證</button>}
      {removal === null && <button type="button" className="button small-button" title="僅從本機佇列移除，不刪除後端資料" aria-label={`${t.remove} ${item.name}`} onClick={()=>queue.remove(item.id)}>{t.remove}</button>}
    </>}/>;
}

function uploadRowNotice(item: UploadDisplayItem): string | null {
  if (item.acceptance === 'acceptance_unknown') return '須查證收據，請勿重新上傳';
  if (item.storageUncertain || item.ingestion === 'needs_reconciliation') return '須完成儲存對帳才能移除';
  if (item.cancellation) return cancelLabels[item.cancellation] ?? null;
  if (item.security === 'rejected' || item.security === 'blocked') return null; // Already visible in the security status.
  if (item.externalTransfer === 'failed') return '外傳核准未成立，請檢查任務';
  if (item.outcome === 'partial') return '部分成功，有未完成的證據';
  if (item.steps?.some(s => s.state === 'retry_wait' && s.blockedReason === 'waiting_for_provider_capacity')) return '等待 Provider 容量';
  if (item.followState === 'unavailable') return '後端狀態暫時無法更新';
  switch (item.reason) {
    case 'extension': return '請改選支援的圖片格式';
    case 'size': return '檔案超過大小限制';
    case 'empty': return '空白檔案無法上傳';
    case 'metadata': return '檔案資訊無效';
    case 'file_missing': return '找不到原檔，請重新選取';
    default: return null;
  }
}

function UploadRowDetails({ item, actionNotes, secondaryActions, receipt }: { item: UploadDisplayItem; actionNotes: readonly RowNote[]; secondaryActions: ReactNode; receipt: boolean }) {
  const steps = processingTracks(item);
  return <>
    {secondaryActions && <div className="upload-detail-links">{secondaryActions}</div>}
    <CollapsibleSection animated title="處理步驟" defaultOpen>
      {item.followState === 'unavailable' && <p className="muted small">以下為上次取得的步驟狀態。</p>}
      {steps.length > 0 ? <PropertyList items={steps.map(track => [track.label, <span className="upload-step-state"><span className={`legend-swatch track-${track.state}`} aria-hidden="true"/>{label(track.raw)}</span>] as const)}/> : <p>尚無已觀測的後端步驟。</p>}
    </CollapsibleSection>
    <CollapsibleSection animated title="識別資料">
      <PropertyList items={[
        ['檔名', item.name], ['收據查證鍵', item.idempotencyKey], ['批次', item.batchId ?? '未提供'],
        ['工作', item.jobId ?? '未提供'], ['Asset', item.assetId ?? '未提供'],
        ['內容版本', item.receiptRevision ?? '未提供'], ['事件游標', item.jobCursor ?? '未提供'],
        ...(item.resolvedAssetId ? [['既有 Asset', item.resolvedAssetId], ['既有內容版本', item.resolvedRevision ?? '未提供']] as const : []),
      ]}/>
    </CollapsibleSection>
    <CollapsibleSection animated title="執行來源">
      <PropertyList items={[
        ['處理方案識別碼', item.plan ?? '未固定'],
        ['外傳授權結果', item.externalTransfer === 'approved' ? '已核准' : item.externalTransfer === 'failed' ? '未成立' : '未回報'],
        ['寫回設定', item.writebackOptOut ? '要求不自動寫回' : '未回報停用要求'],
        ...(item.writebackReason ? [['寫回受理結果', item.writebackReason]] as const : []),
        ...steps.flatMap((track, i) => {
          const step = item.steps?.[i];
          const attempt = step?.execution?.attempt ?? step?.attempts;
          const role = step?.execution?.workerRole;
          return attempt != null || role ? [[track.label, [attempt != null ? `嘗試 ${attempt}` : '', role].filter(Boolean).join(' · ')]] as const : [];
        }),
      ]}/>
    </CollapsibleSection>
    <CollapsibleSection animated title="診斷與操作限制">
      <PropertyList items={[
        ['傳輸', label(item.transfer)], ['後端受理', label(item.acceptance)],
        ['後端狀態', item.followState === 'observed' ? '已讀取' : item.followState === 'pending' ? '正在確認' : item.followState === 'unavailable' ? '暫時無法更新' : '未取得'],
        ...(receipt ? [['收據操作', '收據僅供查閱；工作操作請前往工作詳細資料。']] as const : []),
        ...(item.reason ? [['原因代碼', item.reason === 'offline' ? '離線' : item.reason]] as const : []),
        ...(item.error ? [['錯誤訊息', item.error]] as const : []),
        ...(item.cancellationMessage ? [['取消狀態說明', item.cancellationMessage]] as const : []),
        ...(item.outcome === 'partial' ? [['未完成的證據', item.missingEvidence?.join(', ') || '未提供明細']] as const : []),
        ...actionNotes,
      ]}/>
    </CollapsibleSection>
  </>;
}

function UploadRowView({ item, live, receipt = false, selection, controls, actionNotes = [], readImage, ratingDisplay, deletion }: { item: UploadDisplayItem; live: boolean; receipt?: boolean; selection?: ReactNode; controls?: ReactNode; actionNotes?: readonly RowNote[]; readImage?:ReadAssetViewer|null|undefined; ratingDisplay:ViewerRatingMode; deletion:DeletionController|null }) {
  const { rowRef, expanded, moving, phase, detailsStyle, toggle } = useUploadRowMotion();
  const detailsId = useId();
  const deleted=useDeletionRecords(deletion);
  const reused=item.exactReused===true&&item.ingestion==='duplicate';
  const assetId=reused?item.resolvedAssetId:item.assetId;
  const revision=reused?item.resolvedRevision:item.receiptRevision;
  const blocked=deletionVisibility(deleted,item.post,item.assetId)!=='visible'||deletionVisibility(deleted,null,assetId)!=='visible';
  const eligible=live&&!blocked&&item.security==='passed'&&item.followState==='observed'&&!item.storageUncertain&&(item.ingestion==='stored'||reused);
  const mediaKey=eligible&&assetId&&revision?assetId+':'+revision:null;
  const [media,setMedia]=useState<{key:string;reader:ReadAssetViewer;image:ViewerImage}|null>(null);
  useEffect(()=>{
    if(!mediaKey||!assetId||!revision||!readImage)return;
    const ctrl=new AbortController();
    void readImage(assetId,revision,mediaKey,ctrl.signal).then(image=>{
      if(!ctrl.signal.aborted&&image.key===mediaKey)setMedia({key:mediaKey,reader:readImage,image});
    }).catch(()=>{if(!ctrl.signal.aborted)setMedia(null);});
    return()=>ctrl.abort();
  },[mediaKey,assetId,revision,readImage,item.jobState,item.ai]);
  const image=media&&media.key===mediaKey&&media.reader===readImage?media.image:null;
  const concealed=blocked||(image?viewerConcealed(image,ratingDisplay)||deletionVisibility(deleted,image.post,assetId)!=='visible':ratingDisplay!=='show');
  const sources=concealed||!image?[]:[image.preview,image.sample];
  const {src:visiblePreview,onError:previewError}=useThumbnailSource(sources,image,item.idempotencyKey+':'+(mediaKey??''));
  const tone = item.transfer === 'blocked' && !live ? 'offline' : issue(item) ? 'warning' : item.jobState === 'succeeded' ? 'good' : 'neutral';
  const jobLabel = item.jobState ? label(item.jobState) : null;
  const transferLabel = item.acceptance === 'acceptance_unknown' ? label(item.acceptance)
    : item.transfer === 'transfer_failed' && item.acceptance === 'not_accepted' ? '傳輸失敗' : label(item.transfer);
  const storageLabel = item.exactReused ? '圖片已存在' : item.post?.instanceId==='core'&&item.ingestion==='stored'?'圖片已儲存，分析狀態待查證':label(item.ingestion);
  const jobLink = item.jobId ? <Link className="button small-button" href={'/jobs/' + encodeURIComponent(item.jobId)}>工作詳細</Link> : null;
  const existingImageHref = item.exactReused && item.resolvedAssetId && item.resolvedRevision
    ? `/asset/${item.resolvedAssetId}?revision=${item.resolvedRevision}` : null;
  const verifiedPost = item.post?.instanceId !== 'core' ||
    (image?.post?.instanceId === 'core' && image.post.postId === item.post.postId);
  const storedImageHref = item.post && !blocked && verifiedPost && item.ingestion === 'stored'
    ? `/posts/${encodeURIComponent(item.post.instanceId)}/${encodeURIComponent(item.post.postId)}` : null;
  const primaryImageHref = existingImageHref ?? storedImageHref;
  const primaryImageLabel = existingImageHref ? '查看既有圖片' : '查看圖片';
  // A thumbnail link uses the same authorized detail destination as the previous
  // action. Never make an unverified, concealed or failed preview clickable.
  const previewHref = visiblePreview ? primaryImageHref : null;
  const fallbackImageAction = primaryImageHref && !previewHref
    ? <Link className="button small-button" href={primaryImageHref}>{primaryImageLabel}</Link> : null;
  const secondaryImage = existingImageHref && storedImageHref ? <Link className="button small-button" href={storedImageHref}>查看圖片</Link> : null;
  const secondaryLinks = secondaryImage || (fallbackImageAction && jobLink)
    ? <>{secondaryImage}{fallbackImageAction && jobLink}</> : null;
  const previewTitle = concealed ? '依圖片分級偏好或生命週期遮蔽' : visiblePreview ? '後端授權縮圖' : sources.length ? '縮圖載入失敗，等待重新取得' : item.ingestion === 'stored' || item.ingestion === 'duplicate' ? '縮圖尚未取得' : '等待安全檢查及入庫';
  const previewContent = visiblePreview
    ? <MotionImage key={visiblePreview} className="queue-safe-preview" src={visiblePreview} alt="已儲存圖片" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={previewError} />
    : <Icon name={item.ingestion === 'stored' || item.ingestion === 'duplicate' ? 'check' : 'image'} />;
  const notice = uploadRowNotice(item);
  return <li ref={rowRef} data-motion-row={(receipt?'receipt:':'local:')+item.idempotencyKey} data-motion-phase={phase} className={'upload-item' + (receipt ? ' upload-receipt-item' : '') + (expanded ? ' is-expanded' : '') + (moving ? ' is-transitioning' : '') + (phase === 'collapsing' ? ' is-collapsing' : '')}>
    <div className="upload-row-main">
      <div className="upload-row-visual">
        <button type="button" className="upload-details-toggle" aria-expanded={expanded} aria-controls={detailsId} aria-disabled={moving || undefined} aria-label={expanded ? '收合詳細' : '詳細資料'} title={expanded ? '收合詳細' : '展開詳細'} onClick={toggle}><Icon name="chevron"/></button>
        <div className="file-placeholder queue-preview thumbnail-frame" title={previewTitle}>
          {previewHref?<Link className="thumbnail-link upload-preview-link" href={previewHref} aria-label={primaryImageLabel} title={primaryImageLabel + '：' + item.name}>{previewContent}</Link>:previewContent}
        </div>
      </div>
      <div className="upload-info">
        <strong className="upload-row-filename" title={item.name}>{item.name}</strong>
        <div className="upload-row-meta"><span>{item.size === null ? '檔案大小未提供' : formatBytes(item.size)}</span>
          {item.plan ? <span>{isUploadPlan(item.plan) ? planNames[item.plan] : item.plan}</span> : item.transfer === 'awaiting_confirmation' ? <span>待確認方案</span> : null}
          {live && !expanded && stepProgressSummary(item) && <span className="upload-step-summary">{stepProgressSummary(item)}{item.followState === 'unavailable' ? ' · 上次觀測' : ''}</span>}
        </div>
        {live && <UploadProgress item={item} expanded={expanded}/>}
        {notice && <span className="upload-row-notice" role="status">{notice}</span>}
      </div>
      <div className="upload-row-status" role="group" aria-label="階段狀態">
        <span className="upload-row-primary-status"><Badge tone={tone}>{jobLabel ? `${item.followState === 'observed' ? '工作' : '上次工作'}：${jobLabel}` : transferLabel}</Badge></span>
        <span>儲存：{storageLabel}</span>
        <span>安全：{label(item.security)}</span>
        <span>AI：{label(item.ai)}</span>
      </div>
      <div className="upload-row-actions" role="group" aria-label={item.name + ' 的操作'}>
        {fallbackImageAction ?? jobLink}
        {controls}
      </div>
    </div>
    <div className="upload-row-details" id={detailsId} hidden={phase === 'collapsed'} inert={phase === 'collapsing'} aria-hidden={phase === 'collapsing' || undefined} style={detailsStyle}>
      {phase !== 'collapsed' && <UploadRowDetails item={item} actionNotes={actionNotes} secondaryActions={secondaryLinks} receipt={receipt}/>}
    </div>
    {!receipt && selection}
  </li>;
}
export function UploadPanel({ queue }: { queue: UploadQueuePort }) {
  const snapshot = useSyncExternalStore(queue.subscribe, queue.getSnapshot);
  if (snapshot.items.length === 0) return null;
  return <Link className="global-upload" href="/upload"><span className="global-upload-icon"><Icon name="upload" /></span><span><strong>{t.queue}<span className="count-chip">{snapshot.items.length}</span></strong><small>{queue.mode === 'live' ? `${snapshot.items.filter((i) => i.transfer === 'transferring').length} 傳輸中 · ${snapshot.items.filter((i) => i.ingestion === 'stored').length} 已儲存` : t.notAccepted + ' · ' + t.notStored}</small></span><Icon name="chevron" /></Link>;
}
function ReceiptHistory({ api, items, readJob, filter, readImage, ratingDisplay, deletion }: { api: UploadAPI; items: readonly QueueItem[]; readJob: ReadReceiptJob | undefined; filter: QueueFilter; readImage?:ReadAssetViewer|null|undefined; ratingDisplay:ViewerRatingMode; deletion:DeletionController|null }) {
  const [pages, setPages] = useState<readonly string[]>([]);
  const cursor = pages.at(-1) ?? null;
  const result = useRequest(useCallback((signal: AbortSignal) => api.listReceipts({ limit: 50, ...(cursor ? { cursor } : {}) }, { signal }), [api, cursor]));
  const next = result.data?.nextCursor;
  const canAdvance = !!next && !pages.includes(next);
  const receipts = result.phase === 'success' ? result.data.items : null;
  const [observation, setObservation] = useState<{ receipts: readonly UploadReceipt[]; items: ReadonlyMap<string, UploadDisplayItem> } | null>(null);
  const localItems = useRef(items);
  useEffect(()=>{localItems.current=items;},[items]);
  const acceptedKey = items.filter(i=>i.acceptance==='staged').map(i=>i.idempotencyKey).join(',');
  const previousAccepted = useRef(acceptedKey);
  useEffect(()=>{
    if(previousAccepted.current===acceptedKey)return;
    previousAccepted.current=acceptedKey;
    if(!cursor)result.refresh();
  },[acceptedKey,cursor,result.refresh]);
  useEffect(()=>{
    if(!receipts?.some(r=>r.jobId)||!readJob)return;
    const ctrl=new AbortController();
    const known=new Map<string,UploadDisplayItem>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function sweep() {
      if(ctrl.signal.aborted)return;
      const candidates=receipts!.filter(r=>r.jobId&&!matchingLocalReceipt(r,localItems.current)&&!receiptJobFinished(known.get(r.idempotencyKey)??receiptDisplay(r)));
      await readReceiptJobs(candidates,readJob!,ctrl.signal,(r,item)=>{
        const prior=known.get(r.idempotencyKey);
        if(item && prior?.jobCursor!==undefined && item.jobCursor!==undefined && Number(item.jobCursor)<Number(prior.jobCursor))return;
        known.set(r.idempotencyKey,item??{...(prior??receiptDisplay(r)),followState:'unavailable'});
        setObservation({receipts:receipts!,items:new Map(known)});
      });
      if(!ctrl.signal.aborted)timer=setTimeout(()=>void sweep(),5000);
    }
    void sweep();
    return ()=>{ctrl.abort();if(timer!==undefined)clearTimeout(timer);};
  },[receipts,readJob]);
  const rows = receipts?.flatMap(r=>{
    // A local row owns the controls; suppress only proven receipt identity.
    if(matchingLocalReceipt(r,items))return [];
    const observed=observation?.receipts===receipts?observation.items.get(r.idempotencyKey):undefined;
    const item=observed??{...receiptDisplay(r),...(!readJob&&r.jobId?{followState:'unavailable' as const}:{})};
    return matchesQueueFilter(item,filter)?[item]:[];
  })??[];
  return <>
    <li id="upload-history-section" className="upload-source-note"><span className="small muted">後端受理收據 · 與本機佇列獨立，已匹配的項目不重複列出。</span><button type="button" className="button small-button" onClick={result.refresh}>重新查詢收據</button></li>
    {result.phase==='loading'?<li><Loading/></li>:result.phase==='error'?<li><OfflineState error={result.error} retry={result.refresh} compact/></li>:<>
      {rows.length===0&&<li className="upload-source-note muted small">本頁沒有其他符合篩選的收據。</li>}
      {rows.map(item=><UploadRowView key={'receipt:'+item.idempotencyKey} item={item} live receipt readImage={readImage} ratingDisplay={ratingDisplay} deletion={deletion}/>)}
    </>}
    {result.phase !== 'loading' && <li className="panel-footer button-row" aria-label="收據分頁">
      <button type="button" className="button small-button" disabled={!cursor} onClick={()=>setPages(p=>p.slice(0,-1))}>上一頁</button>
      <button type="button" className="button small-button" disabled={!cursor} onClick={()=>setPages([])}>第一頁</button>
      <span>第 {pages.length+1} 頁</span>
      <button type="button" className="button small-button" disabled={!canAdvance} onClick={()=>{if(canAdvance)setPages([...pages,next]);}}>下一頁</button>
      {receipts && <span className="small muted">本頁 {receipts.length} 筆收據 · 顯示 {rows.length} 筆其他項目</span>}
    </li>}
  </>;
}
