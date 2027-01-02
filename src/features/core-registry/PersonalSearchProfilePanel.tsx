import { useCallback, useEffect, useRef, useState } from 'react';
import { safeError } from '../../core/errors.ts';
import { useRefreshingRequest } from '../../shared/use-request.ts';
import type { CoreRegistryAPI, PersonalProfileSelection } from './contract.ts';

export function PersonalSearchProfilePanel({ api }: { api: CoreRegistryAPI }) {
  const [after, setAfter] = useState<string | undefined>();
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const inflight = useRef<AbortController | null>(null);
  const pref = useRefreshingRequest(useCallback((signal: AbortSignal) => api.getPersonalSearchProfile!({ signal }), [api]));
  const rows = useRefreshingRequest(useCallback((signal: AbortSignal) => api.listResources({ kind: 'profile', state: 'active', workflow_contract: 'search', ...(after ? { after } : {}) }, { signal }), [api, after]));
  const page = rows.phase === 'success' && !rows.checking ? rows.data : null;
  const current = pref.phase === 'success' && !pref.checking ? pref.data : null;
  // Reflect the pinned preference only if this page contains the same active revision.
  const pinned = current?.state === 'ready' ? current.profile : null;
  const saved = pinned && page?.items.find(p => p.id === pinned.resourceId &&
    !p.paused && p.state === 'active' && p.kind === 'profile' && p.activeRevisionId === pinned.revisionId);
  const selectedId = choice || (saved ? String(saved.id) : '');
  const resource = page?.items.find(p => String(p.id) === selectedId && p.kind === 'profile' && !p.paused && p.state === 'active' && p.activeRevisionId !== null && p.activeRevisionId > 0);
  const sectionRef = useRef<HTMLElement | null>(null);
  useEffect(() => () => { inflight.current?.abort(); inflight.current = null; }, [api]);
  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.hash === '#personal-search-profile') {
      sectionRef.current?.scrollIntoView({ block: 'start' });
    }
  }, []);

  async function save(selected: PersonalProfileSelection | null) {
    if (inflight.current || !current || !api.setPersonalSearchProfile) return;
    const controller = new AbortController();
    inflight.current = controller;
    setBusy(true);
    setNotice(null);
    try {
      await api.setPersonalSearchProfile(current.generation, selected, { signal: controller.signal });
      if (!controller.signal.aborted) {
        setNotice(selected ? '已提交個人預設搜尋 Profile，重新查證中。' : '已提交清除，重新查證中。');
        setChoice('');
        pref.refresh();
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setNotice(safeError(error).message + '。已重新查證目前設定，請確認後再操作。');
        setChoice('');
        pref.refresh();
      }
    } finally {
      if (inflight.current === controller) { inflight.current = null; setBusy(false); }
    }
  }

  return <section ref={sectionRef} id="personal-search-profile" className="panel settings-panel" aria-label="個人預設搜尋 Profile">
    <h2>個人預設搜尋 Profile</h2>
    <p className="muted small">儲存在 Core 個人帳號，與分析 Profile 分開管理。僅預先選擇搜尋與 Rerank 的 Profile 修訂。</p>
    {pref.checking ? <p role="status">查證個人搜尋預設…</p> : pref.phase === 'error' ? <p role="alert">{pref.error.code==='unavailable'?'無法讀取預設，請稍後重新查證。':pref.error.message}</p> : current && <>
      <p role="status">{current.state === 'ready' ? current.profile.name + ' · Revision ' + current.profile.revisionId :
        current.state === 'unset' ? '尚未設定' : current.state === 'stale' ? '原預設的 Active Revision 已變更，請重新選擇。' : '原預設已不可使用，請重新選擇或清除。'}</p>
      {current.state !== 'unset' && <button type="button" className="button small-button" disabled={busy} onClick={() => void save(null)}>清除搜尋預設</button>}
    </>}
    {rows.checking ? <p role="status">讀取 Active Search Profiles…</p> : rows.phase === 'error' ? <p role="alert">{rows.error.code==='unavailable'?'可用版本清單暫時無法讀取。':rows.error.message}</p> : page && <>
      <label>選擇 Active Search Profile
        <select value={selectedId} disabled={busy || !current} onChange={e => setChoice(e.target.value)}>
          <option value="">請選擇</option>
          {page.items.filter(p => p.kind === 'profile' && !p.paused && p.state === 'active' && p.activeRevisionId !== null && p.activeRevisionId > 0).map(p =>
            <option key={p.id} value={String(p.id)}>{p.name} · Revision {p.activeRevisionId}</option>)}
        </select>
      </label>
      <div className="button-row">
        <button type="button" className="button small-button" disabled={busy || !after} onClick={() => { setChoice(''); setAfter(undefined); }}>第一頁</button>
        <button type="button" className="button small-button" disabled={busy || !page.next} onClick={() => { setChoice(''); setAfter(page.next ?? undefined); }}>下一頁</button>
        <button type="button" className="button primary" disabled={busy || !current || !resource || resource.activeRevisionId === null} onClick={() => {
          if (resource && resource.activeRevisionId !== null) void save({ resourceId: resource.id, revisionId: resource.activeRevisionId, name: resource.name });
        }}>儲存個人搜尋預設</button>
      </div>
    </>}
    {notice && <p role="status">{notice}</p>}
    <button type="button" className="button small-button" disabled={busy || pref.checking || rows.checking} onClick={() => { setChoice(''); setNotice(null); pref.refresh(); rows.refresh(); }}>重新查證</button>
  </section>;
}
