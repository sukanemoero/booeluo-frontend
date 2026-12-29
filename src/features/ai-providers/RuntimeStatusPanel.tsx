import { useCallback, useEffect, useRef, useState } from 'react';
import { safeError } from '../../core/errors.ts';
import { useRefreshingRequest } from '../../shared/use-request.ts';
import type { CoreRegistryAPI, CoreResource, CoreRuntimeStatus, OperatorBudgetAccount } from '../core-registry/index.ts';

const labels: Readonly<Record<string, string>> = {
  valid: '有效', compatible: '靜態檢查相容', unsupported: '執行設定不支援或政策不符', role_not_selected: '需選擇 Profile 工作角色',
  allowed: '符合部署端點政策', blocked: '政策阻擋', not_required: '無憑證參照',
  metadata_available: '固定版本存在（僅 Metadata）', unpinned: '尚未固定憑證版本', missing: '缺少或已撤銷', unavailable: '無法確認',
  configured: '帳戶已設定且有剩餘額度', no_paid_capacity: '無剩餘付費額度', attempts_exhausted: '嘗試額度已耗盡',
  not_probed: '未主動探測', not_operator_approved: '未列入管理員探測清單', custom_tls_not_probed: '自訂 TLS 未探測',
  rate_limited: '探測頻率受限', unreachable: 'TCP 未連通', tcp_reachable: 'TCP 已連通', system_tls_failed: '系統信任 TLS 未通過', system_tls_reachable: '系統信任 TLS 已連通',
  not_observed: '近 7 天無自己的推論紀錄', dispatched: '已派發，結果未確認', succeeded: '最近一次推論成功', failed: '最近一次推論失敗',
  unknown: '最近一次結果不明', not_sent: '最近一次未送出',
};
function summary(value: CoreRuntimeStatus) {
  if (value.adapter === 'unsupported' || value.destination === 'blocked' || value.credential === 'missing' || value.credential === 'unpinned' || value.budget === 'missing' || value.budget === 'attempts_exhausted') return '設定或執行前置條件受阻';
  if (value.credential === 'unavailable' || value.budget === 'unavailable' || value.observation.state === 'unavailable') return '部分狀態未確認';
  if (value.budget === 'no_paid_capacity') return '無剩餘付費額度';
  return labels[value.observation.state];
}
function time(value: string) { return new Date(value).toLocaleString(); }

// Compact rows fetch only on explicit request: no N+1 background polling.
// Detail is a passive authority/ledger read, never an implicit socket probe.
// Preserves last confirmed snapshot across refresh/probe/transient errors (no flicker).
export function RuntimeStatusPanel({ api, resource, compact = false }: { api: CoreRegistryAPI; resource: CoreResource; compact?: boolean }) {
  const [opened, setOpened] = useState(!compact);
  const revision = resource.activeRevisionId;
  const read = useRefreshingRequest(useCallback((signal: AbortSignal) => opened && revision !== null && api.getRuntimeStatus
    ? api.getRuntimeStatus(resource.id, revision, { signal })
    : Promise.resolve(null), [api, opened, resource.id, revision]));
  const [lastConfirmed, setLastConfirmed] = useState<CoreRuntimeStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = useRef<AbortController | null>(null);

  // Operator budget management (for Connection resources, gated by Backend admin scope).
  const accountId = resource.kind === 'connection' ? `core-conn-${resource.id}` : null;
  const [budgetAccount, setBudgetAccount] = useState<OperatorBudgetAccount | null>(null);
  const [budgetAdminAllowed, setBudgetAdminAllowed] = useState<boolean | null>(null);
  const [monthlyCap, setMonthlyCap] = useState('10');
  const [dailyCap, setDailyCap] = useState('');
  const [maxAttempts, setMaxAttempts] = useState('100');
  const [budgetBusy, setBudgetBusy] = useState(false);
  const [budgetMsg, setBudgetMsg] = useState<string | null>(null);

  useEffect(() => {
    setLastConfirmed(null);
    setError(null);
    return () => { active.current?.abort(); active.current = null; };
  }, [api, resource.id, revision]);

  useEffect(() => {
    if (read.phase === 'success' && read.data && read.data.resourceId === resource.id && read.data.revisionId === revision && read.data.kind === resource.kind) {
      setLastConfirmed(read.data);
    }
  }, [read.phase, read.data, resource.id, revision, resource.kind]);

  useEffect(() => {
    if (compact || !accountId || !api.listOperatorBudgets) return;
    const ac = new AbortController();
    void api.listOperatorBudgets({ signal: ac.signal }).then(list => {
      if (ac.signal.aborted) return;
      setBudgetAdminAllowed(true);
      const found = list.find(a => a.accountId === accountId) ?? null;
      setBudgetAccount(found);
      if (found) {
        setMonthlyCap(String(found.monthlyCapUsd));
        setDailyCap(found.dailyCapUsd !== null ? String(found.dailyCapUsd) : '');
        setMaxAttempts(String(found.maxAttemptsPerDay));
      }
    }).catch(() => {
      if (!ac.signal.aborted) setBudgetAdminAllowed(false);
    });
    return () => ac.abort();
  }, [compact, accountId, api]);

  if (resource.state !== 'active' || revision === null || !api.getRuntimeStatus) {
    return <span className="small muted">尚無 Active Revision</span>;
  }
  const matching = lastConfirmed && lastConfirmed.resourceId === resource.id && lastConfirmed.revisionId === revision && lastConfirmed.kind === resource.kind ? lastConfirmed : null;

  function refresh() {
    setError(null);
    if (opened) read.refresh();
    else setOpened(true);
  }
  async function runProbe() {
    if (active.current || !api.probeRuntimeTransport || revision === null || resource.kind !== 'connection') return;
    const c = new AbortController();
    active.current = c;
    setBusy(true);
    setError(null);
    try {
      const result = await api.probeRuntimeTransport(resource.id, revision, { signal: c.signal });
      if (!c.signal.aborted) setLastConfirmed(result);
    } catch (e) {
      if (!c.signal.aborted) setError(safeError(e).message);
    } finally {
      if (active.current === c) { active.current = null; setBusy(false); }
    }
  }
  async function saveBudget() {
    if (!accountId || !api.putOperatorBudget) return;
    setBudgetBusy(true);
    setBudgetMsg(null);
    try {
      const saved = await api.putOperatorBudget(accountId, {
        monthly_cap_usd: Number(monthlyCap),
        daily_cap_usd: dailyCap.trim() === '' ? null : Number(dailyCap),
        max_attempts_per_day: Number(maxAttempts),
      });
      setBudgetAccount(saved);
      setBudgetMsg(`已儲存預算帳戶 ${accountId}。`);
      refresh();
    } catch (e) {
      setBudgetMsg(safeError(e).message);
    } finally {
      setBudgetBusy(false);
    }
  }

  if (compact) {
    return <div>
      {!opened ? <button type="button" className="button small-button" onClick={refresh}>查狀態</button> : <>
        {matching ? <span className="small">{summary(matching)}{read.checking ? '（更新中…）' : ''}<small className="muted" style={{ display: 'block' }}>{time(matching.checkedAt)}</small></span>
          : read.checking ? <span className="small muted">查證中…</span>
          : <span className="small muted">無法確認</span>}
        <button type="button" className="button small-button" disabled={read.checking} onClick={refresh}>更新</button>
      </>}
    </div>;
  }

  const refreshing = busy || read.checking;
  return <section className="ai-section" aria-label="執行狀態">
    <div className="ai-section-header">
      <div>
        <h3>Runtime status</h3>
        <p className="small muted">Active Revision #{revision} · 與目前未儲存的草稿分開{refreshing ? ' · 更新中…' : ''}</p>
      </div>
      <div className="button-row">
        <button type="button" className="button small-button" disabled={refreshing} onClick={refresh}>
          {read.checking ? '更新中…' : '重新查證'}
        </button>
        {resource.kind === 'connection' && api.probeRuntimeTransport && (
          <button type="button" className="button small-button" disabled={refreshing} onClick={() => void runProbe()}>
            {busy ? '探測中…' : '測試 TCP／TLS（非推論）'}
          </button>
        )}
      </div>
    </div>
    {error && <p role="alert" className="small">{error}{matching ? '（以下仍保留上次確認狀態）' : ''}</p>}
    {read.phase === 'error' && !error && (
      <p role="status" className="small muted">{read.error.message}（未取得最新狀態，不代表離線{matching ? '；以下為上次確認快照' : ''}）</p>
    )}
    {!matching && refreshing && <p role="status">查證中…</p>}
    {matching && <>
      <dl className="ai-summary-list" data-stale={read.phase === 'error' || Boolean(error) ? 'true' : 'false'}>
        {([
          ['Registry 結構', matching.registry],
          ['Runtime／Adapter', matching.adapter],
          ['端點政策', matching.destination],
          ['憑證版本', matching.credential],
          ['預算帳戶', matching.budget === 'missing' && accountId ? `尚未配置（${accountId}）` : (labels[matching.budget] ?? matching.budget)],
          ['TCP／TLS（非推論）', labels[matching.transportProbe] ?? matching.transportProbe],
          ['最近推論', labels[matching.observation.state] ?? matching.observation.state],
        ] as const).map(([title, val]) => (
          <div key={title}><dt>{title}</dt><dd>{labels[val] ?? val}</dd></div>
        ))}
      </dl>
      <p className="small muted">
        檢查時間：{time(matching.checkedAt)} · {matching.connectionCount} 個固定 Connection 修訂。
        {matching.observation.observedAt && ' 最近請求：' + time(matching.observation.observedAt) + (matching.observation.httpStatus ? ' · HTTP ' + matching.observation.httpStatus : '')}
      </p>
    </>}
    <p className="small muted">狀態只涵蓋目前授權的相依圖，以及你自己最近 7 天的實際請求。Metadata 不驗證 API key、Worker 讀取權限或模型可用性。TCP／TLS 測試只對管理員明確核准的 Connection 開啟連線，不發送 HTTP、憑證或推論資料。</p>

    {accountId && budgetAdminAllowed === true && api.putOperatorBudget && (
      <div className="ai-section" style={{ marginTop: 18 }}>
        <div className="ai-section-title">
          <h3>Operator Budget（<code>{accountId}</code>）</h3>
          <p>由 Backend 管理員 API 統一控制；不儲存於 Core Connection 草稿。</p>
        </div>
        {budgetAccount && (
          <p className="small muted" style={{ marginBottom: 10 }}>
            本月已用 ${budgetAccount.spentMonthlyUsd.toFixed(4)} / ${budgetAccount.monthlyCapUsd.toFixed(2)} · 今日嘗試 {budgetAccount.attemptsToday} / {budgetAccount.maxAttemptsPerDay}
            {budgetAccount.unresolvedCount > 0 ? ` · 未結算預留 ${budgetAccount.unresolvedCount}` : ''}
          </p>
        )}
        <div className="ai-field-grid">
          <div className="ai-field">
            <label htmlFor="ai-budget-monthly">月預算上限（USD）</label>
            <input id="ai-budget-monthly" className="ai-input" type="number" min={0} step="any" value={monthlyCap} onChange={e => setMonthlyCap(e.target.value)} />
          </div>
          <div className="ai-field">
            <label htmlFor="ai-budget-daily">每日上限（USD，選填）</label>
            <input id="ai-budget-daily" className="ai-input" type="number" min={0} step="any" placeholder="不限" value={dailyCap} onChange={e => setDailyCap(e.target.value)} />
          </div>
          <div className="ai-field">
            <label htmlFor="ai-budget-attempts">每日最大嘗試次數</label>
            <input id="ai-budget-attempts" className="ai-input" type="number" min={1} max={100000} value={maxAttempts} onChange={e => setMaxAttempts(e.target.value)} />
          </div>
        </div>
        <div className="button-row" style={{ marginTop: 10 }}>
          <button type="button" className="button small-button primary" disabled={budgetBusy} onClick={() => void saveBudget()}>
            {budgetBusy ? '儲存中…' : '儲存預算帳戶'}
          </button>
          {budgetMsg && <span className="small" role="status">{budgetMsg}</span>}
        </div>
      </div>
    )}
    {accountId && budgetAdminAllowed === false && matching?.budget === 'missing' && (
      <p className="small muted" style={{ marginTop: 12 }}>
        預算帳戶 <code>{accountId}</code> 尚未設定；請由具備 Backend 管理權限的操作員配置。
      </p>
    )}
  </section>;
}
