import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { t } from '../../shared/text.ts';
import { Badge, EmptyState, formatBytes, Notice, PageHeader, Loading, OfflineState } from '../../shared/ui/common.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import { Link } from '../../shared/navigation.tsx';
import type { UploadConfig } from './config.ts';
import type { FileDescriptor, QueueItem, UploadQueuePort } from './queue.ts';
import type { UploadAPI, UploadReceipt } from './contract.ts';
import { canClearQueueItem, queueRemovalReason } from './removal-policy.ts';
import { matchingLocalReceipt, readReceiptJobs, receiptDisplay, receiptJobFinished, type ReadReceiptJob, type UploadDisplayItem } from './receipt-view.ts';
import { isUploadPlan, planSelectable, preferredUploadPlan, usesAI, uploadPlanVersions, type UploadPlan, type UploadPlanCatalog } from '../../core/upload-plans.ts';
import { useRequest } from '../../shared/use-request.ts';
import { uploadTracks, processingTracks, safePreview, type Track } from './progress.ts';
import { CompactToolbar, SummaryStrip, TechnicalDetails, WrappingTabs } from '../../shared/ui/Information.tsx';
import './submission.css';
import type { ViewerRatingMode } from '../image-viewer/index.ts';
import { deletionVisibility, type DeletionController } from '../library/index.ts';
import { useDeletionRecords } from '../library/ui.ts';
const labels: Record<string, string> = { awaiting_confirmation: '待確認送出', local_queued: '等待上傳', paused: '已暫停', blocked: '受阻', client_rejected: '本機規則拒絕', canceled: '已取消', transferring: '傳輸中', transferred: '已受理', transfer_failed: '傳輸未確認', unknown: '尚未確認', not_accepted: '未受理', acceptance_unknown: '受理結果未知', staged: '已受理', not_checked: '尚未檢查', pending: '等待處理', scanning: '掃描中', validating: '驗證中', passed: '已通過', rejected: '已拒絕', not_started: '尚未開始', queued: '排隊中', running: '處理中', retry_wait: '等待重試', needs_reconciliation: '待對帳', duplicate: '圖片已存在', stored: '已儲存', failed: '失敗', disabled: '已停用', partial: '部分完成', succeeded: '已完成', superseded: '已取代', cancel_requested: '取消確認中' };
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
export function UploadPage({ queue, api, config, analysisEnabled, planCatalog = null, readReceiptJob, ratingDisplay='show', deletion=null }: { api: UploadAPI; queue: UploadQueuePort; config: UploadConfig; analysisEnabled: boolean; planCatalog?: UploadPlanCatalog | null; readReceiptJob?: ReadReceiptJob; ratingDisplay?:ViewerRatingMode; deletion?:DeletionController|null }) {
  const snapshot = useSyncExternalStore(queue.subscribe, queue.getSnapshot);
  const [tags, setTags] = useState(''); const [source, setSource] = useState('');
  const [analyze, setAnalyze] = useState(false); // Offline metadata only.
  const [selectedPlan, setSelectedPlan] = useState<UploadPlan | null>(null);
  const [approval, setApproval] = useState<{ plan: UploadPlan; draftKey: string } | null>(null);
  const [writebackOptOut, setWritebackOptOut] = useState(false);
  const approvalInput = useRef<HTMLInputElement>(null);
  const live = queue.mode === 'live';
  const [notice, setNotice] = useState(''); const [filter, setFilter] = useState<QueueFilter>('all');
  const [historyOpen, setHistoryOpen] = useState(true);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [cancelTargets, setCancelTargets] = useState<readonly string[] | null>(null);
  const [retryTargets, setRetryTargets] = useState<readonly string[] | null>(null);
  const [dragging, setDragging] = useState(false); const input = useRef<HTMLInputElement>(null);
  const plan = selectedPlan ?? preferredUploadPlan(planCatalog, analysisEnabled);
  const planAllowed = planSelectable(planCatalog, plan, analysisEnabled);
  const needsApproval = usesAI(plan);
  const draftIds = snapshot.items.filter(item => item.transfer === 'awaiting_confirmation').map(item => item.id);
  const draftKey = draftIds.join(',');
  const approved = !!draftKey && approval?.plan === plan && approval.draftKey === draftKey && planAllowed;
  useEffect(() => { setApproval(null); }, [draftKey, plan, planAllowed]);
  function confirm() {
    if (!live) { queue.start(); return; }
    const result = queue.confirm?.(draftIds, { tags: '', source: '', analyze: needsApproval, plan, externalTransferApproved: approved, writebackOptOut }, planCatalog, analysisEnabled);
    if (!result || result.reason) {
      setNotice(result?.reason === 'approval_required' ? '請先確認本批圖片及衍生資料可外傳；已選檔案會保留。' : result?.reason === 'plan_required' ? '處理方案目前不可用；已選檔案會保留。' : '待確認檔案已變更，請重新確認。');
      if (result?.reason === 'approval_required') approvalInput.current?.focus();
      return;
    }
    setApproval(null);
    setNotice('已確認送出 ' + result.confirmed + ' 個項目。');
  }
  function add(files: FileList | null) {
    if (!files) return;
    const descriptors: FileDescriptor[] = [];
    const count = Math.min(files.length, config.maxFilesPerBatch);
    for (let index = 0; index < count; index++) { const file = files.item(index); if (file) descriptors.push(live ? file : { name: file.name, size: file.size, type: file.type, lastModified: file.lastModified }); }
    const result = queue.add(descriptors, live ? { tags: '', source: '', analyze: false } : { tags, source, analyze: analysisEnabled && analyze });
    setNotice(`${t.selected} ${result.added}; ${t.omitted} ${files.length - result.added}`);
    if (live) setApproval(null);
  }
  const visible = snapshot.items.filter(item => matchesQueueFilter(item, filter));
  const canStart = live ? draftIds.length > 0 && !!queue.confirm && planAllowed : !snapshot.paused && snapshot.items.some((item) => ['local_queued','blocked'].includes(item.transfer));
  const cancelableItems = snapshot.items.filter(item => cancelReason(queue, item) === null);
  const retryItems = snapshot.items.filter(retryable);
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
      <div className={`dropzone${dragging ? ' is-dragging' : ''}`} onDragEnter={(event) => { event.preventDefault(); setDragging(true); }} onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; }} onDragLeave={(event) => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false); }} onDrop={(event) => { event.preventDefault(); setDragging(false); add(event.dataTransfer.files); }}>
        <h2><Icon name="upload" /> {t.drop}</h2>
        <p>{live ? '確認前不傳送；未經安全檢查不顯示縮圖。' : t.dropHelp}</p>
        <button className="button primary" onClick={() => input.current?.click()}>{t.selectFiles}</button>
        <small>PNG / JPEG · {formatBytes(live ? Math.min(config.maxFileBytes, 16777216) : config.maxFileBytes)} / file · {config.maxFilesPerBatch} / batch</small>
        <input ref={input} className="sr-only" tabIndex={-1} type="file" aria-label={t.selectFiles} accept={config.allowedExtensions.join(',')} multiple onChange={(event) => { add(event.target.files); event.target.value = ''; }} />
      </div>
      <section className="upload-options">
        <p className="eyebrow">{live?'UPLOAD PLAN':'METADATA'}</p>
        {!live&&<><label>{t.tagsOptional}<input value={tags} maxLength={500} onChange={(e) => setTags(e.target.value)} placeholder="landscape, illustration" /></label>
        <label>{t.sourceOptional}<input value={source} maxLength={1000} onChange={(e) => setSource(e.target.value)} placeholder="https://..." /></label></>}
        {live ? <>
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
          <TechnicalDetails title="方案識別與限制" summary={plan}><p className="small">上傳暫不支援標籤與來源修改。Managed AI 在首個 Admission 準備時固定整批 Execution Plan；重試沿用原 Batch，不切換最新配置。</p><p className="small">{uploadPlanVersions.map(v=>`${planNames[v]}: ${v}`).join(' · ')}</p><p className="small muted">方案可用性由後端目錄、安全與預算政策決定。</p></TechnicalDetails>
        </> : analysisEnabled && <label className="checkbox-label"><input type="checkbox" checked={analyze} onChange={(e) => setAnalyze(e.target.checked)} />{t.aiOption}</label>}
      </section>
    </div>
      {live && <section className="upload-submit-bar" aria-label="本批確認送出">
        <div className="upload-submit-summary">
          <strong>本批待確認 <span>{draftIds.length}</span> 張</strong>
          <small>{planNames[plan]}{!planAllowed ? ' · 方案不可用' : ''}</small>
        </div>
        <div className="upload-submit-actions">
          {needsApproval && <label className={'upload-submit-consent' + (approved ? ' is-approved' : '') + (!planAllowed || !draftKey ? ' is-unavailable' : '')}>
            <input ref={approvalInput} type="checkbox" checked={approved} disabled={!planAllowed || !draftKey} onChange={(e) => { if (e.target.checked) setSelectedPlan(plan); setApproval(e.target.checked ? { plan, draftKey } : null); }} />
            <span className="upload-submit-consent-copy">
              <strong>我已確認本批 AI 外傳授權</strong>
              <small>已逐張確認圖片及其衍生資料可送往已核准的 AI 上游；每批與方案變更均須重新確認。</small>
            </span>
          </label>}
          <button type="button" className="button primary upload-submit-button" disabled={!canStart} onClick={confirm}><Icon name="upload" />確認送出</button>
        </div>
        <p className="upload-submit-notice small" aria-live="polite">{notice}</p>
      </section>}
    </section>
    <section className="panel queue-panel upload-unified-queue">
      <div className="panel-header"><div className="section-title"><h2>{t.queue}</h2><span className="count-chip" title="本機項目數">{snapshot.items.length} 本機</span></div>
        <CompactToolbar label="本機佇列操作">
          <button className="button small-button" disabled={snapshot.items.length === 0} onClick={() => queue.setPaused(!snapshot.paused)}>{snapshot.paused ? t.resume : t.pause}</button>
          <button className="button small-button" disabled={!cancelableItems.some(item=>selected.has(item.id))} onClick={()=>setCancelTargets(cancelableItems.filter(item=>selected.has(item.id)).map(item=>item.id))}>取消選取</button>
          <button className="button small-button" disabled={!cancelableItems.length} onClick={()=>setCancelTargets(cancelableItems.map(item=>item.id))}>取消全部</button>
          <button className="button small-button" disabled={snapshot.paused || !retryItems.length} onClick={()=>setRetryTargets(retryItems.map(item=>item.id))}>重試傳輸失敗</button>
          <button className="button small-button" disabled={!snapshot.items.some(canClearQueueItem)} onClick={() => queue.clearInactive()}>清除已結束／失敗項目</button>
          {!live && <button className="button primary small-button" disabled={!canStart} onClick={confirm}>{t.start}</button>}
        </CompactToolbar>
      </div>
      {cancelTargets && <section className="operations-confirm" aria-label="確認取消"><p>取消選定的 {cancelTargets.length} 個項目，不會刪除已儲存圖片。未支援或已結束的工作會略過；受理不明時只查證、不重傳。</p><div className="button-row"><button className="button primary" onClick={executeCancel}>確認取消</button><button className="button" onClick={()=>setCancelTargets(null)}>返回</button></div></section>}
      {retryTargets && <section className="operations-confirm" aria-label="確認重試"><p>重試 {retryTargets.length} 個本機傳輸；沿用原方案、核准及識別碼，先查受理收據。</p><div className="button-row"><button className="button primary" onClick={()=>{for(const id of retryTargets)queue.retry(id);setRetryTargets(null);}}>確認重試</button><button className="button" onClick={()=>setRetryTargets(null)}>返回</button></div></section>}
      {live && snapshot.items.length > 0 && <div className="upload-batch"><SummaryStrip label="本批上傳摘要" items={[{id:'drafts',label:'待確認',value:draftIds.length},{id:'transferring',label:'傳輸中',value:transferring},{id:'accepted',label:'已受理',value:accepted},{id:'stored',label:'已儲存',value:stored},{id:'issues',label:'需注意',value:snapshot.items.filter(issue).length}]}/><small className="muted">已受理、已儲存與 AI 完成是不同狀態；不合併成虛構的總進度。</small></div>}
      <div className="queue-subheader"><WrappingTabs label="佇列篩選" items={queueFilters} selected={filter} onSelect={setFilter}/>
        {live && <button type="button" className="button small-button" aria-expanded={historyOpen} aria-controls="upload-history-section" onClick={()=>setHistoryOpen(v=>!v)}>{historyOpen?'收合後端收據':'展開後端收據'}</button>}
      </div>
      {live && <PipelineLegend/>}
      {!live && <p className="small" aria-live="polite">{notice}</p>}
      {!live && visible.length === 0 ? <EmptyState icon="upload" title={t.queueEmpty} description={t.queueNote} /> :
        <ul className="upload-items">
          {visible.map((item) => <UploadRow key={item.id} item={item} queue={queue} ratingDisplay={ratingDisplay} deletion={deletion} selected={selected.has(item.id)} onSelect={checked=>setSelected(old=>{const next=new Set(old);if(checked)next.add(item.id);else next.delete(item.id);return next;})} onCancel={()=>setCancelTargets([item.id])} onRetry={()=>setRetryTargets([item.id])} />)}
          {live && visible.length===0 && <li className="upload-source-note muted small">目前篩選沒有本機項目。</li>}
          {live && historyOpen && <ReceiptHistory api={api} items={snapshot.items} readJob={readReceiptJob} filter={filter} ratingDisplay={ratingDisplay} deletion={deletion}/>}
        </ul>}
      <div className="panel-footer muted small">{live ? '重新整理會失去未受理的本機檔案；已受理工作可由收據及任務頁找回。清除列表不會刪除圖片。' : t.queueNote}</div>
    </section>
    <Notice>{t.safetyNote}</Notice>
  </>;
}
const trackLabels = { waiting: '等待', active: '進行中', done: '完成', warning: '需注意', failed: '失敗', disabled: '已停用或取消', unknown: '尚未確認' };
function TrackBar({ track }: { track: Track }) {
  const description = `${track.label}：${label(track.raw)}${track.percent === undefined ? '' : ` · ${track.percent}%`}`;
  return <div className={`process-track track-${track.state}${track.percent === 100 && track.state === 'active' ? ' track-awaiting' : ''}`} tabIndex={0} title={description} aria-label={description}>
    {track.percent === undefined ? <span className="process-fill" aria-hidden="true" /> : <progress max={100} value={track.percent} aria-label={description} />}
    <span className="process-tooltip" aria-hidden="true">{description}</span>
  </div>;
}
function UploadProgress({ item }: { item: UploadDisplayItem }) {
  const steps = processingTracks(item);
  return <div className={`upload-pipeline${item.followState === 'unavailable' ? ' pipeline-stale' : ''}`}>
    <div className="pipeline-main" role="group" aria-label="傳輸、受理、安全檢查、儲存、AI 分析">{uploadTracks(item).map((track) => <TrackBar key={track.id} track={track} />)}</div>
    {steps.length > 0 && <TechnicalDetails title="處理步驟" summary={`${steps.length} 個已觀測步驟`}><div className="pipeline-steps" role="group" aria-label="後端實際處理步驟">{steps.map((track) => <TrackBar key={track.id} track={track} />)}</div></TechnicalDetails>}
  </div>;
}
function PipelineLegend() {
  return <details className="pipeline-legend"><summary>進度圖例</summary><div className="pipeline-legend-items">{Object.entries(trackLabels).map(([state, text]) => <span key={state}><span className={`legend-swatch track-${state}`} />{text}</span>)}</div><p className="muted small">第一列依序為傳輸、受理、安全檢查、儲存、AI 分析。第二列是後端實際工作步驟；指向或聚焦各線段可查看名稱。只有傳輸使用真實百分比。</p></details>;
}
function UploadRow({ item, queue, selected, onSelect, onCancel, onRetry, ratingDisplay, deletion }: { item: QueueItem; queue: UploadQueuePort; selected: boolean; onSelect: (checked:boolean)=>void; onCancel: ()=>void; onRetry: ()=>void; ratingDisplay:ViewerRatingMode; deletion:DeletionController|null }) {
  const unavailable = cancelReason(queue,item);
  const removal = queueRemovalReason(item);
  return <UploadRowView item={item} live={queue.mode === 'live'} ratingDisplay={ratingDisplay} deletion={deletion} selection={<label className="checkbox-label"><input type="checkbox" aria-label={'選取 '+item.name} checked={selected && !unavailable} disabled={!!unavailable} onChange={e=>onSelect(e.target.checked)}/></label>} controls={<>
      {retryable(item) && <button className="icon-button" disabled={queue.getSnapshot().paused} aria-label={t.retry+' '+item.name} onClick={onRetry}><Icon name="refresh" /></button>}
      <button className="button small-button" disabled={!!unavailable} onClick={onCancel}>{t.cancel}</button>
      {unavailable && <small className="muted">{unavailable}</small>}
      {item.cancellation && ['receipt_unknown','job_blocked','job_unknown','job_pending'].includes(item.cancellation) && <button className="button small-button" onClick={()=>queue.recheckCancellation?.(item.id)}>重新查證</button>}
      <button type="button" disabled={removal!==null} className="button small-button" title={removal??'僅從本機佇列移除，不刪除後端資料'} aria-label={`${t.remove} ${item.name}`} onClick={() => queue.remove(item.id)}><Icon name="close" />{t.remove}</button>
      {removal && <small className="muted">{removal}</small>}
    </>}/>;
}

function UploadRowView({ item, live, receipt = false, selection, controls, ratingDisplay, deletion }: { item: UploadDisplayItem; live: boolean; receipt?: boolean; selection?: ReactNode; controls?: ReactNode; ratingDisplay:ViewerRatingMode; deletion:DeletionController|null }) {
  const [failedPreview, setFailedPreview] = useState<string | null>(null);
  const deleted=useDeletionRecords(deletion);
  // Upload job projections do not include a trusted content rating.
  const concealed=ratingDisplay!=='show'||deletionVisibility(deleted,item.post,item.assetId)!=='visible';
  const preview = concealed?null:safePreview(item);
  const fallback = !concealed && item.security === 'passed' && item.ingestion === 'stored' && item.followState === 'observed' && item.post && /^[1-9][0-9]{0,15}$/.test(item.post.postId) ? `/v1/booru/posts/${item.post.postId}/media/preview` : null;
  const [failedFallback, setFailedFallback] = useState<string | null>(null);
  const visiblePreview = preview && preview !== failedPreview ? preview : fallback && fallback !== failedFallback && fallback !== failedPreview ? fallback : null;
  const tone = item.transfer === 'blocked' && !live ? 'offline' : issue(item) ? 'warning' : (item.ingestion === 'stored'||item.exactReused) ? 'good' : 'neutral';
  return <li className={'upload-item' + (receipt ? ' upload-receipt-item' : '')}>
    {selection}
    <div className="file-placeholder queue-preview" title={concealed?'依圖片分級偏好或生命週期遮蔽':visiblePreview ? '後端授權縮圖' : item.ingestion === 'stored' ? '縮圖尚未取得' : '等待安全檢查及入庫'}>{visiblePreview ? <img key={visiblePreview} className="queue-safe-preview" src={visiblePreview} alt="已儲存圖片" loading="lazy" decoding="async" onError={() => { if (visiblePreview === preview) setFailedPreview(visiblePreview); else setFailedFallback(visiblePreview); }} /> : <Icon name={item.ingestion === 'stored' ? 'check' : 'image'} />}</div>
    <div className="upload-info"><strong title={item.name}>{item.name}</strong><span className="muted small">{item.size === null ? '檔案大小未提供' : formatBytes(item.size)}{item.reason ? ` · ${item.reason === 'offline' ? '離線' : item.reason}` : ''}</span>
      {live ? <UploadProgress item={item} /> : <span className="small muted">{label(item.acceptance)} / {t.notChecked} / {t.notStored}</span>}
      {item.plan && <span className="muted small">{isUploadPlan(item.plan)?planNames[item.plan]:item.plan}{item.writebackOptOut ? ' · 要求不自動寫回' : ''}{item.writebackReason ? ` · 受理：${item.writebackReason}` : ''}</span>}
      {(item.batchId||item.jobId||item.plan)&&<TechnicalDetails title="識別資料"><dl><dt>Plan</dt><dd>{item.plan??"未提供"}</dd><dt>Batch</dt><dd>{item.batchId??"未提供"}</dd><dt>Job</dt><dd>{item.jobId??"未提供"}</dd><dt>Asset</dt><dd>{item.assetId??"未提供"}</dd></dl></TechnicalDetails>}
      {item.jobState && <span className="small muted">{receipt && item.followState !== 'observed' ? '上次記錄：' : '工作：'}{label(item.jobState)}{item.followState === 'pending' ? ' · 正在確認' : ''}</span>}
      {item.progress && <span className="small muted">已終止步驟 {item.progress.completed} / {item.progress.known}{item.progress.expansionFinal ? '' : '（仍可能展開）'}</span>}
      {item.outcome === 'partial' && <span className="small">部分成功：{item.missingEvidence?.join(', ') || '部分證據缺失'}</span>}
      {item.followState === 'unavailable' && <span className="small muted">後端狀態暫時無法更新</span>}
      {item.externalTransfer === 'failed' && <span className="small">外傳核准未成立，請檢查任務</span>}
      {item.error && <span className="small" role="alert">{item.error}</span>}
      {item.cancellation && <span className="small" role="status">{cancelLabels[item.cancellation]} · {item.cancellationMessage}</span>}
      {item.acceptance === 'acceptance_unknown' && <span className="small">需先查收據，不能判定未受理。</span>}
    </div>
    <div className="upload-row-status"><Badge tone={tone}>{item.exactReused || item.ingestion==='duplicate' ? '圖片已存在，已略過' : item.ingestion === 'stored' ? '已儲存' : item.acceptance === 'acceptance_unknown' ? '受理結果未知' : item.jobState === 'failed' ? '處理失敗' : item.transfer === 'transfer_failed' ? '傳輸失敗' : label(item.transfer)}</Badge>{live&&<small>安全：{label(item.security)} · AI：{label(item.ai)}</small>}</div>
    <div className="button-row">
      {item.exactReused && item.resolvedAssetId && item.resolvedRevision && <Link className="text-link" href={`/asset/${item.resolvedAssetId}?revision=${item.resolvedRevision}`}>查看既有圖片</Link>}
      {item.post && item.ingestion === 'stored' && <Link className="text-link" href={`/posts/${encodeURIComponent(item.post.instanceId)}/${encodeURIComponent(item.post.postId)}`}>查看圖片</Link>}
      {item.jobId && <Link className="text-link" href={'/jobs/' + encodeURIComponent(item.jobId)}>檢視後端工作</Link>}
      {controls}
    </div>
  </li>;
}
export function UploadPanel({ queue }: { queue: UploadQueuePort }) {
  const snapshot = useSyncExternalStore(queue.subscribe, queue.getSnapshot);
  if (snapshot.items.length === 0) return null;
  return <Link className="global-upload" href="/upload"><span className="global-upload-icon"><Icon name="upload" /></span><span><strong>{t.queue}<span className="count-chip">{snapshot.items.length}</span></strong><small>{queue.mode === 'live' ? `${snapshot.items.filter((i) => i.transfer === 'transferring').length} 傳輸中 · ${snapshot.items.filter((i) => i.ingestion === 'stored').length} 已儲存` : t.notAccepted + ' · ' + t.notStored}</small></span><Icon name="chevron" /></Link>;
}
function ReceiptHistory({ api, items, readJob, filter, ratingDisplay, deletion }: { api: UploadAPI; items: readonly QueueItem[]; readJob: ReadReceiptJob | undefined; filter: QueueFilter; ratingDisplay:ViewerRatingMode; deletion:DeletionController|null }) {
  const [cursor, setCursor] = useState<string | null>(null);
  const result = useRequest(useCallback((signal: AbortSignal) => api.listReceipts({ limit: 50, ...(cursor ? { cursor } : {}) }, { signal }), [api, cursor]));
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
    if(!receipts||!readJob)return;
    const ctrl=new AbortController();
    const known=new Map<string,UploadDisplayItem>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function sweep() {
      if(ctrl.signal.aborted)return;
      const candidates=receipts!.filter(r=>!matchingLocalReceipt(r,localItems.current)&&!receiptJobFinished(known.get(r.idempotencyKey)??receiptDisplay(r)));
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
    const item=observed??{...receiptDisplay(r),...(!readJob?{followState:'unavailable' as const}:{})};
    return matchesQueueFilter(item,filter)?[item]:[];
  })??[];
  return <>
    <li id="upload-history-section" className="upload-source-note"><span className="small muted">後端受理收據 · 與本機佇列獨立，已匹配的項目不重複列出。</span><button type="button" className="button small-button" onClick={result.refresh}>重新查詢收據</button></li>
    {result.phase==='loading'?<li><Loading/></li>:result.phase==='error'?<li><OfflineState error={result.error} retry={result.refresh} compact/></li>:<>
      {rows.length===0&&<li className="upload-source-note muted small">本頁沒有其他符合篩選的收據。</li>}
      {rows.map(item=><UploadRowView key={'receipt:'+item.idempotencyKey} item={item} live receipt ratingDisplay={ratingDisplay} deletion={deletion}/>)}
      <li className="panel-footer button-row"><button type="button" className="button small-button" disabled={!cursor} onClick={()=>setCursor(null)}>第一頁</button><button type="button" className="button small-button" disabled={!result.data.nextCursor} onClick={()=>setCursor(result.data.nextCursor)}>下一頁</button><span className="small muted">本頁 {result.data.items.length} 筆收據 · 顯示 {rows.length} 筆其他項目</span></li>
    </>}
  </>;
}
