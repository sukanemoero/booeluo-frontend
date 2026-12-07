import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { t } from '../../shared/text.ts';
import { Badge, EmptyState, formatBytes, Notice, PageHeader } from '../../shared/ui/common.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import { Link } from '../../shared/navigation.tsx';
import type { UploadConfig } from './config.ts';
import type { FileDescriptor, QueueItem, UploadQueuePort } from './queue.ts';
import type { UploadAPI } from './contract.ts';
import { useRequest } from '../../shared/use-request.ts';
import { Loading, OfflineState } from '../../shared/ui/common.tsx';
const stateLabels: Record<string, string> = { local_queued: t.waiting, paused: t.paused, blocked: t.blocked, client_rejected: t.rejected, canceled: t.canceled };
export function UploadPage({ queue, api, config, analysisEnabled }: {
  api: UploadAPI;
  queue: UploadQueuePort;
  config: UploadConfig;
  analysisEnabled: boolean;
}) {
  const snapshot = useSyncExternalStore(queue.subscribe, queue.getSnapshot);
  const [tags, setTags] = useState('');
  const [source, setSource] = useState('');
  const [analyze, setAnalyze] = useState(false);
  const [approved, setApproved] = useState(false);
  const live = queue.mode === 'live';
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState<'all' | 'active' | 'issues'>('all');
  const input = useRef<HTMLInputElement>(null);
  function add(files: FileList | null) {
    if (!files)
      return;
    // Offline receives metadata only; live retains selected File references without decoding.
    const descriptors: FileDescriptor[] = [];
    if (live && analyze && !approved) { setNotice('請先確認這批圖片及衍生資料已獲外傳核准。'); return; }
    const count = Math.min(files.length, config.maxFilesPerBatch);
    for (let index = 0; index < count; index++) {
      const file = files.item(index);
      if (file)
        descriptors.push(live ? file : { name: file.name, size: file.size, type: file.type, lastModified: file.lastModified });
    }
    const result = queue.add(descriptors, { tags, source, analyze: analysisEnabled && analyze, externalTransferApproved: approved });
    setNotice(`${t.selected} ${result.added}; ${t.omitted} ${files.length - result.added}`);
    if (live) setApproved(false);
  }
  const visible = snapshot.items.filter((item) => filter === 'all' || (filter === 'issues' ? ['blocked', 'client_rejected', 'transfer_failed'].includes(item.transfer) : !['canceled', 'client_rejected'].includes(item.transfer)));
  const canStart = !snapshot.paused && snapshot.items.some((item) => ['local_queued', 'blocked'].includes(item.transfer));
  return <>
    <PageHeader eyebrow="LIBRARY / UPLOAD" title={t.upload} description={t.uploadDescription} action={<Badge tone={live ? 'neutral' : 'offline'}>{live ? 'LIVE / 本機' : t.offline}</Badge>} />

    <div className="upload-top">
      <div className="dropzone" onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; }} onDrop={(event) => { event.preventDefault(); add(event.dataTransfer.files); }}>
        <span className="drop-icon"><Icon name="upload" /></span>
        <h2>{t.drop}</h2>
        <p>{live ? '選取的檔案只保留在記憶體；開始上傳後交由後端安全閘掃描及驗證，不產生本機預覽。' : t.dropHelp}</p>
        <button className="button primary" onClick={() => input.current?.click()}>{t.selectFiles}</button>
        <small>PNG / JPEG ·
          {formatBytes(live ? Math.min(config.maxFileBytes, 16777216) : config.maxFileBytes)} / file ·
          {config.maxFilesPerBatch} / batch
        </small>
        <input ref={input} className="sr-only" tabIndex={-1} type="file" aria-label={t.selectFiles} accept={config.allowedExtensions.join(',')} multiple onChange={(event) => { add(event.target.files); event.target.value = ''; }} />
      </div>

      <section className="panel upload-options">
        <p className="eyebrow">METADATA</p>
        <label>
          {t.tagsOptional}
          <input disabled={live} value={tags} maxLength={500} onChange={(e) => setTags(e.target.value)} placeholder="landscape, illustration" />
        </label>
        <label>
          {t.sourceOptional}
          <input disabled={live} value={source} maxLength={1000} onChange={(e) => setSource(e.target.value)} placeholder="https://..." />
        </label>
        {analysisEnabled && <label className="checkbox-label">
          <input type="checkbox" checked={analyze} onChange={(e) => { setAnalyze(e.target.checked); setApproved(false); }} />
          {live ? '儲存後進行 AI 分析（p2-semantic-v3）' : t.aiOption}
        </label>}
        {live && analyze && <label className="checkbox-label"><input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} />我已逐張確認本批圖片與其衍生資料可送往已核准的 AI 上游。每批需重新確認。</label>}
        {live && <p className="muted small">不分析時使用 p1-storage-v2。上傳時暫不支援標籤與來源修改。</p>}
        <p className="muted small">{t.safetyNote}</p>
      </section>
    </div>

    <section className="panel queue-panel">
      <div className="panel-header">
        <div className="section-title">
          <h2>{t.queue}</h2>
          <span className="count-chip">{snapshot.items.length}</span>
        </div>
        <div className="button-row">
          <button className="button small-button" disabled={snapshot.items.length === 0} onClick={() => queue.setPaused(!snapshot.paused)}>{snapshot.paused ? t.resume : t.pause}</button>
          <button className="button small-button" disabled={!snapshot.items.some((i) => ['canceled', 'client_rejected'].includes(i.transfer))} onClick={() => queue.clearInactive()}>{t.clearInactive}</button>
          <button className="button primary small-button" disabled={!canStart} onClick={() => queue.start()}>{t.start}</button>
        </div>
      </div>
      <div className="queue-subheader">
        <label>
          {t.filter}
          <select value={filter} onChange={(e) => setFilter(e.target.value === 'active' ? 'active' : e.target.value === 'issues' ? 'issues' : 'all')}>
            <option value="all">{t.all}</option>
            <option value="active">{t.waiting}</option>
            <option value="issues">
              {t.blocked} /
              {t.rejected}
            </option>
          </select>
        </label>
        <span className="muted small">
          {live ? '傳輸與後端處理分別呈現' : t.notStored + ' · ' + t.notChecked}
        </span>
      </div>
      <p className="small" aria-live="polite">{notice}</p>
      {visible.length === 0 ? <EmptyState icon="upload" title={t.queueEmpty} description={t.queueNote} /> : <ul className="upload-items">{visible.map((item) => <UploadRow key={item.id} item={item} queue={queue} />)}</ul>}
      <div className="panel-footer muted small">{live ? '重新整理會失去未受理的本機檔案；已受理的工作可由下方收據及任務頁找回。' : t.queueNote}</div>
    </section>
    {live && <ReceiptHistory api={api} />}
    <Notice>{t.safetyNote}</Notice>
  </>;
}
function UploadRow({ item, queue }: {
  item: QueueItem;
  queue: UploadQueuePort;
}) {
  return <li className="upload-item">
    <div className="file-placeholder"><Icon name="image" /></div>
    <div className="upload-info">
      <strong title={item.name}>{item.name}</strong>
      <span className="muted small">
        {formatBytes(item.size)} ·
        {item.reason && item.reason !== 'offline' ? item.reason : 'local metadata'}
      </span>
      <span className="small muted">
        {item.acceptance} / 安全：{item.security} / 儲存：{item.ingestion} / AI：{item.ai}
      </span>
    </div>
    {item.transfer === 'transferring' && item.bytesSent !== undefined && <span className="small">已傳送 {formatBytes(item.bytesSent)}{item.bytesTotal ? ' / ' + formatBytes(item.bytesTotal) : ''}</span>}
    {item.jobId && <Link className="text-link" href={'/jobs/' + encodeURIComponent(item.jobId)}>檢視後端工作</Link>}
    {item.externalTransfer === 'failed' && <span className="small">外傳核准未成立，請檢查任務</span>}
    {item.error && <span className="small" role="alert">{item.error}</span>}
    <Badge tone={item.transfer === 'blocked' ? 'offline' : 'neutral'}>{stateLabels[item.transfer] ?? item.transfer}</Badge>
    <div className="button-row">
      {['blocked', 'transfer_failed'].includes(item.transfer) && <button className="icon-button" aria-label={`${t.retry} ${item.name}`} onClick={() => queue.retry(item.id)}><Icon name="refresh" /></button>}
      {!['client_rejected', 'canceled', 'transferred'].includes(item.transfer) && item.acceptance !== 'acceptance_unknown' && <button className="button small-button" onClick={() => queue.cancel(item.id)}>{t.cancel}</button>}
      <button disabled={item.transfer === 'transferring' || item.acceptance === 'acceptance_unknown'} className="icon-button" aria-label={`${t.remove} ${item.name}`} onClick={() => queue.remove(item.id)}><Icon name="close" /></button>
    </div>
  </li>;
}
export function UploadPanel({ queue }: {
  queue: UploadQueuePort;
}) {
  const snapshot = useSyncExternalStore(queue.subscribe, queue.getSnapshot);
  if (snapshot.items.length === 0)
    return null;
  return <Link className="global-upload" href="/upload">
    <span className="global-upload-icon"><Icon name="upload" /></span>
    <span>
      <strong>
        {t.queue}
        <span className="count-chip">{snapshot.items.length}</span>
      </strong>
      <small>
        {queue.mode === 'live' ? `${snapshot.items.filter((item) => item.acceptance === 'staged').length} 已受理` : t.notAccepted + ' · ' + t.notStored}
      </small>
    </span>
    <Icon name="chevron" />
  </Link>;
}

function ReceiptHistory({ api }: { api: UploadAPI }) {
  const [cursor, setCursor] = useState<string | null>(null);
  const result = useRequest(useCallback((signal: AbortSignal) => api.listReceipts({ limit: 50, ...(cursor ? { cursor } : {}) }, { signal }), [api, cursor]));
  return <section className="panel panel-body">
    <div className="button-row"><h2>已受理的上傳收據</h2><button className="button" onClick={result.refresh}>重新查詢</button></div>
    <p className="muted small">收據只代表後端受理，不代表掃描或永久儲存成功。檔案名稱不會被存入瀏覽器。</p>
    {result.phase === 'loading' ? <Loading /> : result.phase === 'error' ? <OfflineState error={result.error} retry={result.refresh} /> : <>
      {result.data.items.length === 0 ? <p>尚無收據。</p> : <ul className="data-list">{result.data.items.map((r) => <li key={r.idempotencyKey}><Link href={'/jobs/' + encodeURIComponent(r.jobId)}>{r.jobId}</Link><Badge>{r.state}</Badge><span>{r.plan} · {r.storageState ?? '未取得儲存狀態'}</span></li>)}</ul>}
      <div className="button-row"><button className="button" disabled={!cursor} onClick={() => setCursor(null)}>第一頁</button><button className="button" disabled={!result.data.nextCursor} onClick={() => setCursor(result.data.nextCursor)}>下一頁</button></div>
    </>}
  </section>;
}
