import { useEffect, useRef, useState } from 'react';
import type { AccountAPI } from './accounts.ts';

type Result<K extends keyof AccountAPI> = Awaited<ReturnType<AccountAPI[K]>>;
const states: Record<string, string> = { active: '使用中', suspended: '已停權', unknown: '未確認' };
export function AccountWorkspace({ api, adminScope, stepUp }: { api: AccountAPI; adminScope: boolean; stepUp: string }) {
  const [me, setMe] = useState<Result<'me'>>();
  const [accounts, setAccounts] = useState<Result<'accounts'>>();
  const [groups, setGroups] = useState<Result<'groups'>>();
  const [name, setName] = useState('');
  const [member, setMember] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    void api.me(ctrl.signal).then(data => { if (!ctrl.signal.aborted) setMe(data); })
      .catch(() => { if (!ctrl.signal.aborted) setNotice('無法讀取 Core 帳號，請確認登入與圖庫讀取權限。'); });
    return () => { ctrl.abort(); pending.current?.abort(); pending.current = null; };
  }, [api]);
  async function run(work: (signal: AbortSignal) => Promise<void>, confirm?: string) {
    if (!me?.admin || !adminScope || pending.current || (confirm && !window.confirm(confirm))) return;
    const ctrl = new AbortController();
    pending.current = ctrl;
    setBusy(true);
    setNotice('');
    try {
      await work(ctrl.signal);
      if (ctrl.signal.aborted) return;
      if (confirm) {
        setNotice('操作已確認。');
        setName('');
        setMember('');
        const refreshed = await api.me(ctrl.signal);
        if (ctrl.signal.aborted) return;
        setMe(refreshed);
        if (refreshed.admin && refreshed.userId === me.userId) await load(ctrl.signal);
        else { setAccounts(undefined); setGroups(undefined); }
      }
    } catch {
      if (!ctrl.signal.aborted) {
        setAccounts(undefined);
        setGroups(undefined);
        setNotice(confirm ? '請重新載入確認操作結果，並檢查管理權限及二次驗證。系統不會自動重送。' : '無法取得管理清單，請確認權限。');
      }
    } finally {
      if (pending.current === ctrl) { pending.current = null; setBusy(false); }
    }
  }
  async function load(signal: AbortSignal) {
    const [a, g] = await Promise.all([api.accounts(signal), api.groups(signal)]);
    if (!signal.aborted) { setAccounts(a); setGroups(g); setMember(''); }
  }
  const selected = accounts?.items.find(a => a.userId === Number(member) && a.state === 'active');
  return <section className="panel settings-panel" aria-busy={busy}>
    <h2>我的帳號</h2>
    {notice && <p role="status">{notice}</p>}
    {me && <>
      <p>{me.name} · #{me.userId} · {states[me.state] ?? me.state} · {me.admin ? '管理員' : '成員'}（等級 {me.level ?? '未知'}）</p>
      <p>所屬群組　{me.groups.map(g => g.name).join('、') || '尚未加入群組'}</p>
      <p>模型執行或管理操作需要更高驗證等級時，請先完成
        <a href={stepUp}>二次驗證</a>。驗證會離開此分頁，請先等批次送出完畢。</p>
      {me.admin && !adminScope && <p>目前登入未授予 core.accounts.admin，無法管理帳號。</p>}
      {me.admin && adminScope && <>
        <h3>管理帳號與群組</h3>
        <p>變更權限前請完成二次驗證。停權和恢復會讓該帳號的 Core 工作階段失效。</p>
        <div className="button-row">
          <button className="button" type="button" disabled={busy} onClick={() => void run(load)}>{accounts ? '重新載入' : '載入管理清單'}</button>
        </div>
        {accounts && groups && <fieldset disabled={busy}>
          <legend>帳號</legend>
          {accounts.items.map(u => <p key={u.userId}>
            #{u.userId} {u.name} · {u.admin ? '管理員' : '成員'} · {states[u.state] ?? u.state}　
            {u.userId !== me.userId && (u.state === 'active' || u.state === 'suspended') &&
              <button className="button small-button" type="button" onClick={() => void run(
                s => api.suspend(me.userId, u.userId, u.state === 'active', s),
                `確認${u.state === 'active' ? '停權' : '恢復'} ${u.name} (#${u.userId})？現有工作階段會失效。`
              )}>{u.state === 'active' ? '停權' : '恢復'}</button>}
          </p>)}
          {accounts.next && <button type="button" className="button" onClick={() => void run(async s => {
            const more = await api.accounts(s, accounts.next!);
            if (!s.aborted) setAccounts({ ...more, items: [...accounts.items, ...more.items] });
          })}>更多帳號</button>}
          <h3>群組</h3>
          <div className="button-row">
            <label>名稱 <input value={name} maxLength={80} onChange={e => setName(e.target.value)} /></label>
            <button type="button" className="button" disabled={!name.trim() || new TextEncoder().encode(name.trim()).length > 80}
              onClick={() => void run(s => api.createGroup(name.trim(), s), `建立群組「${name.trim()}」？`)}>新增群組</button>
          </div>
          <label>要加入群組的帳號 <select value={member} onChange={e => setMember(e.target.value)}>
            <option value="">選擇使用中的帳號</option>
            {accounts.items.filter(a => a.state === 'active').map(a => <option key={a.userId} value={a.userId}>#{a.userId} {a.name}</option>)}
          </select></label>
          {groups.items.map(g => <details key={g.id}>
            <summary>{g.name} · {g.members.length} 位成員</summary>
            <button type="button" className="button" disabled={!selected || g.members.some(m => m.userId === selected.userId)}
              onClick={() => selected && void run(s => api.membership(g.id, selected.userId, true, s),
                `將 ${selected.name} (#${selected.userId}) 加入「${g.name}」並授予群組權限？`)}>加入選定帳號</button>
            {g.members.map(m => <p key={m.userId}>#{m.userId} {m.name}　
              <button type="button" className="button small-button" onClick={() => void run(s => api.membership(g.id, m.userId, false, s),
                `將 ${m.name} (#${m.userId}) 移出「${g.name}」並移除群組權限？`)}>移除</button>
            </p>)}
          </details>)}
          {groups.next && <button type="button" className="button" onClick={() => void run(async s => {
            const more = await api.groups(s, groups.next!);
            if (!s.aborted) setGroups({ ...more, items: [...groups.items, ...more.items] });
          })}>更多群組</button>}
        </fieldset>}
      </>}
    </>}
  </section>;
}
