import { useCallback, useState, useSyncExternalStore } from 'react';
import { Link } from '../../shared/navigation.tsx';
import { useRefreshingRequest } from '../../shared/use-request.ts';
import { parsePostIds, type CoreAnalysisBatch } from './core-analysis.ts';

const labels = {
  waiting: '等待 Core 發佈', ready: '等待處理', checking: '正在核對', approving: '正在設定授權',
  sending: '送出中', accepted: '已受理', skipped: '未送出', unknown: '待查證',
};
function Consent({ count, upload, onStart }: { count: number; upload: boolean; onStart: () => boolean }) {
  const [transfer, setTransfer] = useState(false);
  const [run, setRun] = useState(false);
  const [stale, setStale] = useState(false);
  return <>
    <label className="checkbox-label"><input type="checkbox" checked={transfer} onChange={e => setTransfer(e.target.checked)} />
      同意連結這 {count} 張圖片並開啟外部模型傳輸。授權會持續有效，即使分析失敗也會保留，可在各圖片詳情撤銷。</label>
    <label className="checkbox-label"><input type="checkbox" checked={run} onChange={e => setRun(e.target.checked)} />
      同意這一批使用所選版本與分析項目，傳送圖片衍生資料或文字給模型，每張可能產生費用。</label>
    <button type="button" className="button primary" disabled={!transfer || !run || !count} onClick={() => {
      if (!transfer || !run) return;
      setTransfer(false);
      setRun(false);
      setStale(!onStart());
    }}>{upload ? '上傳後自動分析' : '批次分析已發佈圖片'}（{count} 張）</button>
    {stale && <p role="alert">本批內容已變更，請重新確認。</p>}
  </>;
}

export function CoreAnalysisPanel({ batch, drafts, published, canUpload, confirmUpload, gallery=false }: {
  gallery?:boolean;
  batch: CoreAnalysisBatch; drafts: readonly string[]; published: readonly string[];
  canUpload: boolean; confirmUpload: () => boolean;
}) {
  const snapshot = useSyncExternalStore(batch.subscribe, batch.getSnapshot);
  const [mode, setMode] = useState<'closed' | 'drafts' | 'posts'>(gallery?'posts':'closed');
  const [raw, setRaw] = useState(gallery?published.join(', '):'');
  const [after, setAfter] = useState<string>();
  const [selected, setSelected] = useState('personal');
  const [target, setTarget] = useState('');
  const open = mode !== 'closed' && !snapshot.running;
  const profiles = useRefreshingRequest(useCallback((signal: AbortSignal) =>
    open ? batch.recovery.coreProfiles(after, { signal }) : Promise.resolve(null), [open, batch, after]));
  const saved = useRefreshingRequest(useCallback((signal: AbortSignal) =>
    open ? batch.recovery.personalAnalysisProfile({ signal }) : Promise.resolve(null), [open, batch]));
  const page = profiles.phase === 'success' && !profiles.checking ? profiles.data : null;
  const personal = saved.phase === 'success' && !saved.checking && saved.data?.state === 'ready' ? saved.data.profile : null;
  const profile = selected === 'personal' ? personal : page?.items.find(p => String(p.resourceId) === selected);
  const options = useRefreshingRequest(useCallback((signal: AbortSignal) =>
    profile ? batch.options(profile, signal) : Promise.resolve([]), [batch, profile]));
  const targets = options.phase === 'success' && !options.checking ? options.data : [];
  const posts = parsePostIds(raw);
  const upload = mode === 'drafts';
  const input = upload ? { drafts } : { posts };
  const count = upload ? drafts.length : posts.length;
  return <section className="panel settings-panel" aria-label="圖片批次分析">
    <h2>圖片批次分析</h2>
    <p className="small">每批選一項分析。等待發佈及送出期間請保持此分頁開啟。離開上傳頁仍會繼續，重新整理或登出會中止未送出的項目。</p>
    {snapshot.rows.length > 0 && <div>
      <strong>{snapshot.label}</strong>
      <p role="status">{snapshot.running ? '處理中' : '本批送出流程已結束'} · 已受理 {snapshot.rows.filter(r => r.state === 'accepted').length} / {snapshot.rows.length}，實際結果請查看工作。</p>
      {snapshot.running && <button className="button" type="button" onClick={() => batch.stop()}>停止後續分析（保留上傳、已送出的工作與授權）</button>}
      <ul>{snapshot.rows.map(r => <li key={r.key}>
        {r.post ? <Link href={`/posts/core/${r.post}`}>{r.name}</Link> : r.name} · {labels[r.state]} {r.message}
        {r.job && <Link href={`/jobs/${r.job}`}>查看工作</Link>}
      </li>)}</ul>
    </div>}
    {!gallery && !snapshot.running && <div className="button-row">
      <button type="button" className="button" aria-pressed={upload} onClick={() => setMode('drafts')}>上傳後套用 Profile（{drafts.length} 張）</button>
      <button type="button" className="button" aria-pressed={mode === 'posts'} onClick={() => setMode('posts')}>分析已發佈圖片</button>
      {open && <button type="button" className="button" onClick={() => setMode('closed')}>收合</button>}
    </div>}
    {open && <>
      {upload ? <p>僅處理本次待確認的檔案，通過安全掃描並取得發佈收據後才分析。新圖片可選畫面描述、內容分級或整張圖片向量。</p> : <>
        <label>Core Post ID（最多 100 張，以空白或逗號分隔）
          <textarea readOnly={gallery} rows={2} maxLength={2000} value={raw} onChange={e => setRaw(e.target.value)} />
        </label>
        {raw && !posts.length && <p role="alert">請確認編號為正整數、沒有重複且未超過 100 張。</p>}
        {!gallery && published.length > 0 && <button type="button" className="button" disabled={published.length > 100}
          onClick={() => setRaw([...new Set(published)].join(', '))}>填入本機佇列已發佈的編號</button>}
        <p className="small">語意、氛圍、主體與增強向量需要已有分析結果。</p>
      </>}
      <label>分析 Profile <select value={selected} onChange={e => { setSelected(e.target.value); setTarget(''); }}>
        <option value="personal">{personal ? `個人預設 · ${personal.name} (rev ${personal.revisionId})` : '請選擇可用版本'}</option>
        {page?.items.map(p => <option key={p.resourceId} value={p.resourceId}>{p.name} · #{p.resourceId} rev {p.revisionId}</option>)}
      </select></label>
      {page?.next && <button type="button" className="button" onClick={() => { setSelected('personal'); setTarget(''); setAfter(page.next!); }}>下一頁</button>}
      {after && <button type="button" className="button" onClick={() => { setSelected('personal'); setTarget(''); setAfter(undefined); }}>第一頁</button>}
      {!profile && !profiles.checking && !page?.items.length && <p>沒有可讀取的分析 Profile。<Link href="/ai-providers">管理 Profile</Link></p>}
      {profile && !options.checking && !targets.length && <p role="status">無法確認此版本有可用的分析項目，請重新選擇。</p>}
      <label>分析項目 <select value={target} onChange={e => setTarget(e.target.value)}>
        <option value="">選擇一項</option>
        {targets.map(([id, , label]) => <option key={id} value={id} disabled={upload && id.startsWith('embed_') && id !== 'embed_image'}>{label}</option>)}
      </select></label>
      {profile && count > 0 && (!upload || (canUpload && (!target.startsWith('embed_') || target === 'embed_image'))) &&
        targets.some(([id]) => id === target) && <Consent key={JSON.stringify([input, profile, target])} count={count} upload={upload}
          onStart={() => {
            const started = batch.start({ input, profile, capability: target, transfer: true, run: true }, upload ? confirmUpload : undefined);
            if (started) { setMode(gallery?'posts':'closed'); setTarget(''); setRaw(''); }
            return started;
          }} />}
    </>}
  </section>;
}
