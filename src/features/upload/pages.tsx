import { useRef, useState, useSyncExternalStore } from 'react';
import { t } from '../../shared/text.ts';
import { Badge, EmptyState, formatBytes, Notice, PageHeader } from '../../shared/ui/common.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import { Link } from '../../shared/navigation.tsx';
import type { UploadConfig } from './config.ts';
import type { QueueItem, UploadQueue } from './queue.ts';
const stateLabels: Record<string, string> = { local_queued: t.waiting, paused: t.paused, blocked: t.blocked, client_rejected: t.rejected, canceled: t.canceled };
export function UploadPage({ queue, config, analysisEnabled }: {
  queue: UploadQueue;
  config: UploadConfig;
  analysisEnabled: boolean;
}) {
  const snapshot = useSyncExternalStore(queue.subscribe, queue.getSnapshot);
  const [tags, setTags] = useState('');
  const [source, setSource] = useState('');
  const [analyze, setAnalyze] = useState(false);
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState<'all' | 'active' | 'issues'>('all');
  const input = useRef<HTMLInputElement>(null);
  function add(files: FileList | null) {
    if (!files)
      return;
    // Copy only primitive descriptors; File bytes and references are never retained.
    const descriptors = [];
    const count = Math.min(files.length, config.maxFilesPerBatch);
    for (let index = 0; index < count; index++) {
      const file = files.item(index);
      if (file)
        descriptors.push({ name: file.name, size: file.size, type: file.type, lastModified: file.lastModified });
    }
    const result = queue.add(descriptors, { tags, source, analyze: analysisEnabled && analyze });
    setNotice(`${t.selected} ${result.added}; ${t.omitted} ${files.length - result.added}`);
  }
  const visible = snapshot.items.filter((item) => filter === 'all' || (filter === 'issues' ? ['blocked', 'client_rejected'].includes(item.transfer) : !['canceled', 'client_rejected'].includes(item.transfer)));
  const canStart = !snapshot.paused && snapshot.items.some((item) => ['local_queued', 'blocked'].includes(item.transfer));
  return <>
    <PageHeader eyebrow="LIBRARY / UPLOAD" title={t.upload} description={t.uploadDescription} action={<Badge tone="offline">{t.offline}</Badge>} />

    <div className="upload-top">
      <div className="dropzone" onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; }} onDrop={(event) => { event.preventDefault(); add(event.dataTransfer.files); }}>
        <span className="drop-icon"><Icon name="upload" /></span>
        <h2>{t.drop}</h2>
        <p>{t.dropHelp}</p>
        <button className="button primary" onClick={() => input.current?.click()}>{t.selectFiles}</button>
        <small>PNG / JPEG ·
          {formatBytes(config.maxFileBytes)} / file ·
          {config.maxFilesPerBatch} / batch
        </small>
        <input ref={input} className="sr-only" tabIndex={-1} type="file" aria-label={t.selectFiles} accept={config.allowedExtensions.join(',')} multiple onChange={(event) => { add(event.target.files); event.target.value = ''; }} />
      </div>

      <section className="panel upload-options">
        <p className="eyebrow">METADATA</p>
        <label>
          {t.tagsOptional}
          <input value={tags} maxLength={500} onChange={(e) => setTags(e.target.value)} placeholder="landscape, illustration" />
        </label>
        <label>
          {t.sourceOptional}
          <input value={source} maxLength={1000} onChange={(e) => setSource(e.target.value)} placeholder="https://..." />
        </label>
        {analysisEnabled && <label className="checkbox-label">
          <input type="checkbox" checked={analyze} onChange={(e) => setAnalyze(e.target.checked)} />
          {t.aiOption}
        </label>}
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
          {t.notStored} ·
          {t.notChecked}
        </span>
      </div>
      <p className="sr-only" aria-live="polite">{notice}</p>
      {visible.length === 0 ? <EmptyState icon="upload" title={t.queueEmpty} description={t.queueNote} /> : <ul className="upload-items">{visible.map((item) => <UploadRow key={item.id} item={item} queue={queue} />)}</ul>}
      <div className="panel-footer muted small">{t.queueNote}</div>
    </section>
    <Notice>{t.safetyNote}</Notice>
  </>;
}
function UploadRow({ item, queue }: {
  item: QueueItem;
  queue: UploadQueue;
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
        {t.notAccepted} /
        {t.notChecked} /
        {t.notStored} / AI:
        {item.ai === 'disabled' ? t.disabled : t.notStarted}
      </span>
    </div>
    <Badge tone={item.transfer === 'blocked' ? 'offline' : 'neutral'}>{stateLabels[item.transfer] ?? item.transfer}</Badge>
    <div className="button-row">
      {item.transfer === 'blocked' && <button className="icon-button" aria-label={`${t.retry} ${item.name}`} onClick={() => queue.retry(item.id)}><Icon name="refresh" /></button>}
      {!['client_rejected', 'canceled'].includes(item.transfer) && <button className="button small-button" onClick={() => queue.cancel(item.id)}>{t.cancel}</button>}
      <button className="icon-button" aria-label={`${t.remove} ${item.name}`} onClick={() => queue.remove(item.id)}><Icon name="close" /></button>
    </div>
  </li>;
}
export function UploadPanel({ queue }: {
  queue: UploadQueue;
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
        {t.notAccepted} ·
        {t.notStored}
      </small>
    </span>
    <Icon name="chevron" />
  </Link>;
}
