import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppError, safeError } from '../../core/errors.ts';
import { Link } from '../../shared/navigation.tsx';
import { useRuntimeMonitor } from './RuntimeMonitorProvider.tsx';
import { runtimeBlockers } from './runtime-monitor.ts';
import { aiProvidersDetailPath, KIND_META } from './types.ts';
import { isValidDecimalString, type CoreRegistryAPI, type CoreResource, type CoreRuntimeStatus, type OperatorBudgetAccount } from '../core-registry/index.ts';

const labels: Readonly<Record<string, string>> = {
  valid: '有效', compatible: '靜態檢查相容', unsupported: '執行設定不支援或政策不符', role_not_selected: '需於 Profile 指派工作角色',
  allowed: '符合部署端點政策', blocked: '端點遭部署政策阻擋', not_required: '不需要憑證（HTTP）',
  metadata_available: '已取得憑證版本（僅 Metadata）', unpinned: '尚未固定憑證版本', missing: '版本不存在或已撤銷', unavailable: '暫時無法確認',
  configured: '帳戶已設定且有剩餘額度', no_paid_capacity: '無剩餘付費額度', attempts_exhausted: '嘗試額度已耗盡',
  not_probed: '未主動探測', not_operator_approved: '未列入管理員探測清單', custom_tls_not_probed: '自訂 TLS 未探測',
  rate_limited: '探測頻率受限', unreachable: 'TCP 未連通', tcp_reachable: 'TCP 已連通', system_tls_failed: '系統信任 TLS 未通過', system_tls_reachable: '系統信任 TLS 已連通',
  not_observed: '近 7 天無自己的推論紀錄', dispatched: '已派發，結果未確認', succeeded: '最近一次推論成功', failed: '最近一次推論失敗',
  unknown: '最近一次結果不明', not_sent: '最近一次未送出',
};

function summary(value: CoreRuntimeStatus) {
  const issues = runtimeBlockers(value);
  if (issues.length > 0) return issues.join('、');
  return labels[value.observation.state] ?? value.observation.state;
}

function formatUsdDisplay(raw: string): string {
  const m = raw.match(/^(-?\d+)(?:\.(\d+))?$/);
  if (!m) return `$${raw}`;
  const whole = m[1]!;
  const frac = (m[2] ?? '').replace(/0+$/, '');
  if (frac.length === 0) return `$${whole}.00`;
  if (frac.length === 1) return `$${whole}.${frac}0`;
  return `$${whole}.${frac}`;
}

function time(value: string) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('zh-TW', { hour12: false });
}

type BudgetAccessState = 'loading' | 'allowed' | 'denied' | 'unavailable';

export function RuntimeStatusPanel({ api, resource, compact = false }: { api: CoreRegistryAPI; resource: CoreResource; compact?: boolean }) {
  const monitor = useRuntimeMonitor();
  const row = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(!compact);
  const revision = resource.activeRevisionId;
  const unsupportedKind = resource.kind === 'strategy';
  const target = useMemo(() => !unsupportedKind && !resource.paused && resource.state === 'active' && revision !== null
    ? { kind: resource.kind, id: resource.id, revision } : null, [unsupportedKind, resource.paused, resource.state, resource.kind, resource.id, revision]);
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

  if (unsupportedKind) return <span className="small muted">不適用（沿用所屬 Profile 狀態）</span>;
  if (resource.paused) return <span className="small">已暫停新工作</span>;
  if (resource.state === 'archived') return <span className="small muted">已封存</span>;
  if (!target) return <span className="small muted">草稿，未啟用</span>;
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
    const section = KIND_META[resource.kind].section;
    const credIssue = matching && (matching.credential === 'unavailable' || matching.credential === 'unpinned' || matching.credential === 'missing');
    const budgetIssue = matching && (matching.budget === 'missing' || matching.budget === 'no_paid_capacity' || matching.budget === 'attempts_exhausted' || matching.budget === 'unavailable');
    const nextHref = resource.kind === 'connection' && credIssue
      ? aiProvidersDetailPath(section, resource.id, 'credentials')
      : aiProvidersDetailPath(section, resource.id, 'status');
    const nextLabel = resource.kind === 'connection' && credIssue
      ? '檢查憑證'
      : budgetIssue
        ? '查看預算'
        : '查看狀態';
    return <div ref={row} className="ai-runtime-compact">
      {matching ? <span className="small" data-stale={snapshot?.error ? 'true' : 'false'}>
        {snapshot?.error ? '顯示上次結果（更新失敗）：' : ''}{summary(matching)}{checking ? '（檢查中…）' : ''}
        <small className="muted" style={{ display: 'block' }}>上次檢查：{time(matching.checkedAt)}</small>
        {(credIssue || budgetIssue) && (
          <Link className="text-link small" href={nextHref}>{nextLabel}</Link>
        )}
      </span> : checking ? <span className="small muted">檢查中…</span> :
        snapshot?.error ? <span className="small muted">{snapshot.error.code === 'forbidden' ? '權限不足，無法讀取執行狀態' : snapshot.error.code === 'unauthenticated' ? '尚未登入或工作階段已過期' : '暫時無法確認，請重試'}</span> : <span className="small muted">尚未檢查</span>}
      <button type="button" className="button small-button" disabled={checking} onClick={refresh}>
        重新檢查狀態
      </button>
    </div>;
  }

  const refreshing = busy || checking;
  const transport = probe?.transportProbe ?? matching?.transportProbe ?? 'not_probed';
  const blockers = matching ? runtimeBlockers(matching) : [];
  return <section className="ai-section" aria-label="執行狀態">
    <div className="ai-section-header">
      <div>
        <h3>執行狀態與檢查</h3>
        <p className="small muted">目前啟用修訂 #{revision} · 與未儲存草稿分開{refreshing ? ' · 檢查中…' : ''}</p>
      </div>
      <div className="button-row">
        <button type="button" className="button small-button" disabled={refreshing} onClick={refresh}>
          {checking ? '檢查中…' : '重新檢查狀態'}
        </button>
        {resource.kind === 'connection' && api.probeRuntimeTransport && (
          <button type="button" className="button small-button" disabled={refreshing} onClick={() => void runProbe()}>
            {busy ? '探測中…' : '測試 TCP／TLS（非推論）'}
          </button>
        )}
      </div>
    </div>
    {error && <p role="alert" className="small">{error}{matching ? '（以下仍顯示上次檢查的舊結果）' : ''}</p>}
    {snapshot?.error && !error && (
      <p role="status" className="small muted">{snapshot.error.message}（未取得最新狀態，不代表服務離線{matching ? '；以下為上次確認的舊結果' : ''}）</p>
    )}
    {!matching && refreshing && <p role="status">檢查中…</p>}
    {matching && <>
      {blockers.length > 0 && (
        <div className="ai-callout warning" role="status">
          <div className="ai-grow">
            <strong>目前待排除項目：{blockers.join('、')}</strong>
            <div className="ai-row-actions" style={{ justifyContent: 'flex-start', marginTop: 8 }}>
              {resource.kind === 'connection' && (matching.credential === 'unavailable' || matching.credential === 'unpinned' || matching.credential === 'missing') && (
                <Link className="button small-button" href={aiProvidersDetailPath('connections', resource.id, 'credentials')}>前往憑證設定</Link>
              )}
              <button type="button" className="button small-button" disabled={refreshing} onClick={refresh}>重新檢查狀態</button>
            </div>
          </div>
        </div>
      )}
      <dl className="ai-summary-list" data-stale={snapshot?.error || Boolean(error) ? 'true' : 'false'}>
        {([
          ['設定結構', matching.registry],
          ['執行相容性', matching.adapter],
          ['端點政策', matching.destination],
          ['憑證版本', matching.credential],
          ['預算帳戶', matching.budget === 'missing' ? '尚未配置預算帳戶' : (labels[matching.budget] ?? matching.budget)],
          ['TCP／TLS（非推論）', labels[transport] ?? transport],
          ['最近推論', labels[matching.observation.state] ?? matching.observation.state],
        ] as const).map(([title, val]) => (
          <div key={title}><dt>{title}</dt><dd>{labels[val] ?? val}</dd></div>
        ))}
      </dl>
      <p className="small muted">
        {probe && <>上次手動連線測試：{time(probe.checkedAt)} · </>}
        上次檢查時間：{time(matching.checkedAt)}{snapshot?.error || error ? '（顯示舊結果）' : ''} · 共涵蓋 {matching.connectionCount} 個固定連線修訂。
        {matching.observation.observedAt && ' 最近推論：' + time(matching.observation.observedAt)}
      </p>
      <details style={{ marginTop: 8 }}>
        <summary className="small muted" style={{ cursor: 'pointer' }}>進階診斷資訊</summary>
        <div className="small muted" style={{ marginTop: 6 }}>
          資源 #{matching.resourceId} · 修訂 #{matching.revisionId} · 類型 <code>{matching.kind}</code>
          {accountId && <> · 預算帳戶 <code>{accountId}</code></>}
          {matching.observation.httpStatus ? <> · 最近 HTTP {matching.observation.httpStatus}</> : null}
        </div>
      </details>
    </>}
    <p className="small muted" style={{ marginTop: 8 }}>頁面可見時約每 30 秒重新查詢 Metadata，不會自動連線測試或送出付費推論。查 Metadata、測試 TCP／TLS 連線與實際送出模型請求為不同操作。</p>

    {accountId && budgetAccess === 'allowed' && api.putOperatorBudget && (
      <div className="ai-section" style={{ marginTop: 18 }}>
        <div className="ai-section-title">
          <h3>預算上限設定</h3>
          <p>累計總上限由後端管理員介面統一控制；不儲存於連線草稿，調整上限不會重置歷史已用金額。</p>
        </div>
        {budgetAccount ? (
          <p className="small muted" style={{ marginBottom: 10 }}>
            累計已結算 <span title={`$${budgetAccount.settledUsd}`}>{formatUsdDisplay(budgetAccount.settledUsd)}</span> / 上限 <span title={`$${budgetAccount.capUsd}`}>{formatUsdDisplay(budgetAccount.capUsd)}</span> · 剩餘 <span title={`$${budgetAccount.remainingUsd}`}>{formatUsdDisplay(budgetAccount.remainingUsd)}</span> · 預留中 <span title={`$${budgetAccount.reservedOpenUsd}`}>{formatUsdDisplay(budgetAccount.reservedOpenUsd)}</span>
            {budgetAccount.dailyCapUsd !== null ? <> · 當日（UTC）<span title={`$${budgetAccount.dailyUsedUsd}`}>{formatUsdDisplay(budgetAccount.dailyUsedUsd)}</span> / <span title={`$${budgetAccount.dailyCapUsd}`}>{formatUsdDisplay(budgetAccount.dailyCapUsd)}</span></> : <> · 當日（UTC）<span title={`$${budgetAccount.dailyUsedUsd}`}>{formatUsdDisplay(budgetAccount.dailyUsedUsd)}</span></>}
            {` · 累計嘗試 ${budgetAccount.attempts} / ${budgetAccount.maxAttempts}`}
            {budgetAccount.unknownReservations > 0 ? ` · 未決預留 ${budgetAccount.unknownReservations} 筆` : ''}
          </p>
        ) : (
          <p className="small muted" style={{ marginBottom: 10 }}>
            尚未建立此連線的預算帳戶；建立前無法派發付費推論。
          </p>
        )}
        <div className="ai-field-grid">
          <div className="ai-field">
            <label htmlFor="ai-budget-cap">累計預算上限（美元）</label>
            <input id="ai-budget-cap" className="ai-input" type="text" inputMode="decimal" value={capUsd} onChange={e => setCapUsd(e.target.value)} />
            <div className="ai-hint">請輸入十進位數字，例如 0.50</div>
          </div>
          <div className="ai-field">
            <label htmlFor="ai-budget-daily">每日上限（UTC，美元，選填）</label>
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
            <label htmlFor="ai-budget-reason">異動備註（選填）</label>
            <input id="ai-budget-reason" className="ai-input" type="text" maxLength={256} value={reason} onChange={e => setReason(e.target.value)} />
          </div>
        </div>
        {budgetAccount && (
          <details style={{ marginTop: 8 }}>
            <summary className="small muted" style={{ cursor: 'pointer' }}>精確金額與帳戶代碼</summary>
            <p className="small muted" style={{ marginTop: 4 }}>
              帳戶 <code>{accountId}</code> · 已結算 ${budgetAccount.settledUsd} · 上限 ${budgetAccount.capUsd} · 剩餘 ${budgetAccount.remainingUsd} · 預留 ${budgetAccount.reservedOpenUsd} · 未決 ${budgetAccount.unresolvedUsd} · 邏輯上限 {budgetAccount.maxLogicalAttempts} · 並發上限 {budgetAccount.maxConcurrentPaid}
            </p>
          </details>
        )}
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
        尚未設定此連線的預算帳戶（<code>{accountId}</code>）；請聯繫具預算管理權限的操作員配置。
      </p>
    )}
    {accountId && budgetAccess === 'unavailable' && (
      <p className="small muted" style={{ marginTop: 12 }}>
        暫時無法連線後端查詢預算帳戶（服務暫時不可用，不代表無權限或未建立）。
      </p>
    )}
  </section>;
}
