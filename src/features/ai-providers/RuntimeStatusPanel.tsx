import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppError, safeError } from '../../core/errors.ts';
import { useRuntimeMonitor } from './RuntimeMonitorProvider.tsx';
import { isValidDecimalString, type CoreRegistryAPI, type CoreResource, type CoreRuntimeStatus, type OperatorBudgetAccount } from '../core-registry/index.ts';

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

type BudgetAccessState = 'loading' | 'allowed' | 'denied' | 'unavailable';

export function RuntimeStatusPanel({ api, resource, compact = false }: { api: CoreRegistryAPI; resource: CoreResource; compact?: boolean }) {
  const monitor = useRuntimeMonitor();
  const row = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(!compact);
  const revision = resource.activeRevisionId;
  const target = useMemo(() => !resource.paused && resource.state === 'active' && revision !== null
    ? { kind: resource.kind, id: resource.id, revision } : null, [resource.paused, resource.state, resource.kind, resource.id, revision]);
  useEffect(() => {
    if (!compact || !row.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => setVisible(entries.at(-1)?.isIntersecting === true));
    observer.observe(row.current);
    return () => observer.disconnect();
  }, [compact, target]);
  const snapshot = useSyncExternalStore(
    useCallback((notify: () => void) => visible && target && monitor ? monitor.watch(target, notify) : () => {}, [visible, target, monitor]),
    useCallback(() => visible && target && monitor ? monitor.snapshot(target) : null, [visible, target, monitor]),
  );
  const checking = snapshot?.checking === true;
  const matching = snapshot?.data ?? null;
  const [probe, setProbe] = useState<CoreRuntimeStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = useRef<AbortController | null>(null);

  // Operator budget management (for Connection resources, gated by Backend admin scope).
  // Canonical Backend contract: cumulative lifetime cap (decimal string), optional UTC daily cap,
  // total attempts, logical attempts, concurrent paid, and operator audit reason.
  const accountId = resource.kind === 'connection' ? `core-conn-${resource.id}` : null;
  const [budgetAccount, setBudgetAccount] = useState<OperatorBudgetAccount | null>(null);
  const [budgetAccess, setBudgetAccess] = useState<BudgetAccessState>('loading');
  const [capUsd, setCapUsd] = useState('0.50');
  const [dailyCapUsd, setDailyCapUsd] = useState('');
  const [maxAttempts, setMaxAttempts] = useState('20');
  const [maxLogicalAttempts, setMaxLogicalAttempts] = useState('2');
  const [maxConcurrentPaid, setMaxConcurrentPaid] = useState('1');
  const [reason, setReason] = useState('');
  const [confirmCapChange, setConfirmCapChange] = useState(false);
  const [budgetBusy, setBudgetBusy] = useState(false);
  const [budgetMsg, setBudgetMsg] = useState<string | null>(null);

  useEffect(() => {
    setProbe(null);
    setError(null);
    return () => { active.current?.abort(); active.current = null; };
  }, [api, resource.id, revision]);

  useEffect(() => {
    if (matching) return;
    active.current?.abort();
    setProbe(null);
  }, [matching]);

  useEffect(() => {
    if (compact || !accountId || !api.listOperatorBudgets || !target) return;
    const ac = new AbortController();
    setBudgetAccess('loading');
    void api.listOperatorBudgets({ signal: ac.signal }).then(list => {
      if (ac.signal.aborted) return;
      setBudgetAccess('allowed');
      const found = list.find(a => a.account === accountId) ?? null;
      setBudgetAccount(found);
      if (found) {
        setCapUsd(found.capUsd);
        setDailyCapUsd(found.dailyCapUsd ?? '');
        setMaxAttempts(String(found.maxAttempts));
        setMaxLogicalAttempts(String(found.maxLogicalAttempts));
        setMaxConcurrentPaid(String(found.maxConcurrentPaid));
      }
      setConfirmCapChange(false);
    }).catch((err: unknown) => {
      if (ac.signal.aborted) return;
      if (err instanceof AppError && (err.code === 'unauthenticated' || err.code === 'forbidden')) {
        setBudgetAccess('denied');
      } else {
        setBudgetAccess('unavailable');
      }
    });
    return () => ac.abort();
  }, [compact, accountId, api, target]);

  if (resource.paused) return <span className="small">已暫停執行</span>;
  if (!target) return <span className="small muted">尚無啟用版本</span>;
  if (!monitor) return <span className="small muted">未提供執行狀態查詢</span>;

  function refresh() {
    setError(null);
    if (!visible) setVisible(true);
    else if (target) monitor?.refresh(target);
  }
  async function runProbe() {
    if (active.current || !api.probeRuntimeTransport || revision === null || resource.kind !== 'connection') return;
    const c = new AbortController();
    active.current = c;
    setBusy(true);
    setError(null);
    try {
      const result = await api.probeRuntimeTransport(resource.id, revision, { signal: c.signal });
      if (!c.signal.aborted) {
        setProbe(result);
        refresh();
      }
    } catch (e) {
      if (!c.signal.aborted) {
        setProbe(null);
        setError(safeError(e).message);
        if (target) monitor?.refresh(target);
      }
    } finally {
      if (active.current === c) { active.current = null; setBusy(false); }
    }
  }
  async function saveBudget() {
    if (!accountId || !api.putOperatorBudget) return;
    const trimmedCap = capUsd.trim();
    const trimmedDaily = dailyCapUsd.trim();
    if (!isValidDecimalString(trimmedCap)) {
      setBudgetMsg('請輸入有效的累計上限金額（十進位字串，例如 0.50）。');
      return;
    }
    if (trimmedDaily !== '' && !isValidDecimalString(trimmedDaily)) {
      setBudgetMsg('請輸入有效的 UTC 每日上限金額（十進位字串，或留空表示不限）。');
      return;
    }
    const attemptsNum = Number(maxAttempts);
    const logicalNum = Number(maxLogicalAttempts);
    const concurrentNum = Number(maxConcurrentPaid);
    if (!Number.isSafeInteger(attemptsNum) || attemptsNum < 1 || !Number.isSafeInteger(logicalNum) || logicalNum < 1 || !Number.isSafeInteger(concurrentNum) || concurrentNum < 1) {
      setBudgetMsg('嘗試次數與並發上限必須為正整數。');
      return;
    }
    if (budgetAccount && !confirmCapChange) {
      setBudgetMsg('修改既有累計預算上限前，請先勾選確認選項。');
      return;
    }
    setBudgetBusy(true);
    setBudgetMsg(null);
    try {
      const saved = await api.putOperatorBudget(accountId, {
        cap_usd: trimmedCap,
        daily_cap_usd: trimmedDaily === '' ? null : trimmedDaily,
        max_attempts: attemptsNum,
        max_logical_attempts: logicalNum,
        max_concurrent_paid: concurrentNum,
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      });
      setBudgetAccount(saved);
      setCapUsd(saved.capUsd);
      setDailyCapUsd(saved.dailyCapUsd ?? '');
      setMaxAttempts(String(saved.maxAttempts));
      setMaxLogicalAttempts(String(saved.maxLogicalAttempts));
      setMaxConcurrentPaid(String(saved.maxConcurrentPaid));
      setConfirmCapChange(false);
      setBudgetMsg(`已儲存累計預算帳戶 ${accountId}。`);
      refresh();
    } catch (e) {
      const err = safeError(e);
      setBudgetMsg(err.code ? `${err.message} (${err.code})` : err.message);
    } finally {
      setBudgetBusy(false);
    }
  }

  if (compact) {
    return <div ref={row} className="ai-runtime-compact">
      {matching ? <span className="small" data-stale={snapshot?.error ? 'true' : 'false'}>
        {snapshot?.error ? '更新失敗，上次結果：' : ''}{summary(matching)}{checking ? '（更新中…）' : ''}
        <small className="muted" style={{ display: 'block' }}>{time(matching.checkedAt)}</small>
      </span> : checking ? <span className="small muted">查證中…</span> :
        snapshot?.error ? <span className="small muted">{snapshot.error.code==='forbidden'||snapshot.error.code==='unauthenticated'?snapshot.error.message:'尚無法確認，請重試'}</span> : <span className="small muted">尚未查證</span>}
      <button type="button" className="button small-button" disabled={checking} onClick={refresh}>
        {matching ? '更新' : '查狀態'}
      </button>
    </div>;
  }

  const refreshing = busy || checking;
  const transport = probe?.transportProbe ?? matching?.transportProbe ?? 'not_probed';
  return <section className="ai-section" aria-label="執行狀態">
    <div className="ai-section-header">
      <div>
        <h3>Runtime status</h3>
        <p className="small muted">Active Revision #{revision} · 與目前未儲存的草稿分開{refreshing ? ' · 更新中…' : ''}</p>
      </div>
      <div className="button-row">
        <button type="button" className="button small-button" disabled={refreshing} onClick={refresh}>
          {checking ? '更新中…' : '重新查證'}
        </button>
        {resource.kind === 'connection' && api.probeRuntimeTransport && (
          <button type="button" className="button small-button" disabled={refreshing} onClick={() => void runProbe()}>
            {busy ? '探測中…' : '測試 TCP／TLS（非推論）'}
          </button>
        )}
      </div>
    </div>
    {error && <p role="alert" className="small">{error}{matching ? '（以下仍保留上次確認狀態）' : ''}</p>}
    {snapshot?.error && !error && (
      <p role="status" className="small muted">{snapshot.error.message}（未取得最新狀態，不代表離線{matching ? '；以下為上次確認快照' : ''}）</p>
    )}
    {!matching && refreshing && <p role="status">查證中…</p>}
    {matching && <>
      <dl className="ai-summary-list" data-stale={snapshot?.error || Boolean(error) ? 'true' : 'false'}>
        {([
          ['Registry 結構', matching.registry],
          ['Runtime／Adapter', matching.adapter],
          ['端點政策', matching.destination],
          ['憑證版本', matching.credential],
          ['預算帳戶', matching.budget === 'missing' && accountId ? `尚未配置（${accountId}）` : (labels[matching.budget] ?? matching.budget)],
          ['TCP／TLS（非推論）', labels[transport] ?? transport],
          ['最近推論', labels[matching.observation.state] ?? matching.observation.state],
        ] as const).map(([title, val]) => (
          <div key={title}><dt>{title}</dt><dd>{labels[val] ?? val}</dd></div>
        ))}
      </dl>
      <p className="small muted">
        {probe && <>上次手動連線測試時間：{time(probe.checkedAt)} · </>}
        狀態檢查時間：{time(matching.checkedAt)} · {matching.connectionCount} 個固定 Connection 修訂。
        {matching.observation.observedAt && ' 最近請求：' + time(matching.observation.observedAt) + (matching.observation.httpStatus ? ' · HTTP ' + matching.observation.httpStatus : '')}
      </p>
    </>}
    <p className="small muted">頁面可見時約每 30 秒更新狀態，不會自動連線測試。狀態只涵蓋目前授權的相依圖，以及你自己最近 7 天的實際請求。Metadata 不驗證 API key、Worker 讀取權限或模型可用性。TCP／TLS 測試只對管理員明確核准的 Connection 開啟連線，不發送 HTTP、憑證或推論資料。</p>

    {accountId && budgetAccess === 'allowed' && api.putOperatorBudget && (
      <div className="ai-section" style={{ marginTop: 18 }}>
        <div className="ai-section-title">
          <h3>Operator Budget（<code>{accountId}</code>）</h3>
          <p>累計總上限帳本由 Backend 管理員 API 統一控制；不儲存於 Core Connection 草稿，修改上限不會重置歷史已用金額。</p>
        </div>
        {budgetAccount ? (
          <p className="small muted" style={{ marginBottom: 10 }}>
            累計已結算 ${budgetAccount.settledUsd} / 累計上限 ${budgetAccount.capUsd} · 剩餘 ${budgetAccount.remainingUsd} · 進行中預留 ${budgetAccount.reservedOpenUsd} · 未決 ${budgetAccount.unresolvedUsd}
            {budgetAccount.dailyCapUsd !== null ? ` · UTC 當日已用 $${budgetAccount.dailyUsedUsd} / $${budgetAccount.dailyCapUsd}` : ` · UTC 當日已用 $${budgetAccount.dailyUsedUsd}`}
            {` · 累計嘗試 ${budgetAccount.attempts} / ${budgetAccount.maxAttempts} · 邏輯嘗試上限 ${budgetAccount.maxLogicalAttempts} · 最大並發付費 ${budgetAccount.maxConcurrentPaid}`}
            {budgetAccount.unknownReservations > 0 ? ` · 未決預留筆數 ${budgetAccount.unknownReservations}` : ''}
          </p>
        ) : (
          <p className="small muted" style={{ marginBottom: 10 }}>
            預算帳戶 <code>{accountId}</code> 尚未建立；建立前此 Connection 無法派發付費推論。
          </p>
        )}
        <div className="ai-field-grid">
          <div className="ai-field">
            <label htmlFor="ai-budget-cap">累計預算上限（USD，十進位字串）</label>
            <input id="ai-budget-cap" className="ai-input" type="text" inputMode="decimal" value={capUsd} onChange={e => setCapUsd(e.target.value)} />
          </div>
          <div className="ai-field">
            <label htmlFor="ai-budget-daily">UTC 每日次要上限（USD，選填）</label>
            <input id="ai-budget-daily" className="ai-input" type="text" inputMode="decimal" placeholder="留空表示不限" value={dailyCapUsd} onChange={e => setDailyCapUsd(e.target.value)} />
          </div>
          <div className="ai-field">
            <label htmlFor="ai-budget-attempts">累計最大嘗試次數</label>
            <input id="ai-budget-attempts" className="ai-input" type="number" min={1} max={100000} value={maxAttempts} onChange={e => setMaxAttempts(e.target.value)} />
          </div>
          <div className="ai-field">
            <label htmlFor="ai-budget-logical">單一邏輯任務最大嘗試次數</label>
            <input id="ai-budget-logical" className="ai-input" type="number" min={1} max={100} value={maxLogicalAttempts} onChange={e => setMaxLogicalAttempts(e.target.value)} />
          </div>
          <div className="ai-field">
            <label htmlFor="ai-budget-concurrent">最大並發付費請求數</label>
            <input id="ai-budget-concurrent" className="ai-input" type="number" min={1} max={100} value={maxConcurrentPaid} onChange={e => setMaxConcurrentPaid(e.target.value)} />
          </div>
          <div className="ai-field">
            <label htmlFor="ai-budget-reason">稽核原因（選填，最多 256 bytes）</label>
            <input id="ai-budget-reason" className="ai-input" type="text" maxLength={256} value={reason} onChange={e => setReason(e.target.value)} />
          </div>
        </div>
        {budgetAccount && (
          <label className="checkbox-label small" style={{ marginTop: 10 }}>
            <input type="checkbox" checked={confirmCapChange} onChange={e => setConfirmCapChange(e.target.checked)} />
            我確認調整累計預算上限（歷史已結算金額與嘗試次數將保留，不會歸零）
          </label>
        )}
        <div className="button-row" style={{ marginTop: 10 }}>
          <button type="button" className="button small-button primary" disabled={budgetBusy} onClick={() => void saveBudget()}>
            {budgetBusy ? '儲存中…' : '儲存預算帳戶'}
          </button>
          {budgetMsg && <span className="small" role="status">{budgetMsg}</span>}
        </div>
      </div>
    )}
    {accountId && budgetAccess === 'denied' && matching?.budget === 'missing' && (
      <p className="small muted" style={{ marginTop: 12 }}>
        預算帳戶 <code>{accountId}</code> 尚未設定；請確認登入狀態與預算管理權限，請由操作員配置。
      </p>
    )}
    {accountId && budgetAccess === 'unavailable' && (
      <p className="small muted" style={{ marginTop: 12 }}>
        暫時無法連線 Backend 查詢預算帳戶 <code>{accountId}</code>（服務不可用，與無權限或未建立不同）。
      </p>
    )}
  </section>;
}
