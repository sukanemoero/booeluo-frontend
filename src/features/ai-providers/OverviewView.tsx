import { useCallback } from 'react';
import { useSharedAICounts } from '../../shared/ai-counts.tsx';
import { useRequest } from '../../shared/use-request.ts';
import { Link } from '../../shared/navigation.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import type { CoreRegistryAPI, CoreResource, CoreResourceKind } from '../core-registry/index.ts';
import {
  KIND_META,
  aiProvidersListPath,
  aiProvidersNewPath,
  aiProvidersOverviewPath,
  type AIProvidersSection,
} from './types.ts';

function SectionTabs({
  active,
  counts,
}: {
  active: 'overview' | AIProvidersSection;
  counts?: Partial<Record<CoreResourceKind, { loaded: number; hasMore: boolean }>>;
}) {
  const shared = useSharedAICounts();
  const tabs: Array<{
    key: 'overview' | AIProvidersSection;
    label: string;
    href: string;
    kind?: CoreResourceKind;
  }> = [
    { key: 'overview', label: '總覽', href: aiProvidersOverviewPath() },
    { key: 'connections', label: 'Connections', href: aiProvidersListPath('connections'), kind: 'connection' },
    { key: 'models', label: 'Models', href: aiProvidersListPath('models'), kind: 'model' },
    { key: 'profiles', label: 'Profiles', href: aiProvidersListPath('profiles'), kind: 'profile' },
    { key: 'strategies', label: 'Strategies', href: aiProvidersListPath('strategies'), kind: 'strategy' },
  ];
  return (
    <nav className="ai-tabs" aria-label="AI Providers 分類">
      {tabs.map((t) => {
        const fromShared = t.kind ? shared[t.kind] : null;
        const fromProp = t.kind ? counts?.[t.kind] : undefined;
        const display =
          fromShared !== null ? { loaded: fromShared.count, hasMore: fromShared.hasMore } : fromProp;
        return (
          <Link
            key={t.key}
            href={t.href}
            className={`ai-tab ${active === t.key ? 'active' : ''}`}
            aria-current={active === t.key ? 'page' : undefined}
          >
            {t.label}
            {display !== undefined && (
              <span
                className="ai-tab-count"
                title={display.hasMore ? '目前頁已載入數量（尚有更多）' : '已載入數量'}
              >
                {display.loaded}
                {display.hasMore ? '+' : ''}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

export { SectionTabs };

function summarize(items: readonly CoreResource[], hasMore: boolean) {
  const active = items.filter((r) => r.state === 'active').length;
  const draft = items.filter((r) => r.state === 'draft').length;
  return { loaded: items.length, hasMore, active, draft };
}

async function nextAction(api: CoreRegistryAPI, signal: AbortSignal) {
  for (const kind of ['connection', 'model'] as const) {
    // Read at most three pages and check at most four live bindings per kind.
    // A partial or unauthorized result is never proof that no resources exist.
    let after: string | undefined,
      scanned = 0,
      verified = false;
    for (let page = 0; page < 3 && !verified; page++) {
      const result = await api.listResources(
        { kind, state: 'active', ...(after ? { after } : {}) },
        { signal },
      );
      for (const row of result.items) {
        if (row.kind !== kind || row.state !== 'active' || row.paused || !row.activeRevisionId) continue;
        if (++scanned > 4) return null;
        try {
          const pin = await api.resolveActive(row.id, { signal });
          if (pin.kind === kind && pin.resourceId === row.id && pin.revisionId === row.activeRevisionId) {
            verified = true;
            break;
          }
        } catch {
          if (signal.aborted) return null;
        }
      }
      if (!result.next) break;
      if (page === 2 && !verified) return null;
      after = result.next;
    }
    if (!verified) return scanned ? null : kind;
  }
  return 'profile' as const;
}
export function OverviewView({ api, writable }: { api: CoreRegistryAPI; writable: boolean }) {
  const conns = useRequest(
    useCallback((signal: AbortSignal) => api.listResources({ kind: 'connection' }, { signal }), [api]),
  );
  const models = useRequest(
    useCallback((signal: AbortSignal) => api.listResources({ kind: 'model' }, { signal }), [api]),
  );
  const profiles = useRequest(
    useCallback((signal: AbortSignal) => api.listResources({ kind: 'profile' }, { signal }), [api]),
  );

  const connSum = conns.data ? summarize(conns.data.items, conns.data.next !== null) : null;
  const modelSum = models.data ? summarize(models.data.items, models.data.next !== null) : null;
  const profileSum = profiles.data ? summarize(profiles.data.items, profiles.data.next !== null) : null;

  const counts = {
    ...(connSum ? { connection: { loaded: connSum.loaded, hasMore: connSum.hasMore } } : {}),
    ...(modelSum ? { model: { loaded: modelSum.loaded, hasMore: modelSum.hasMore } } : {}),
    ...(profileSum ? { profile: { loaded: profileSum.loaded, hasMore: profileSum.hasMore } } : {}),
  };

  const action = useRequest(
    useCallback(
      (signal: AbortSignal) => (writable ? nextAction(api, signal) : Promise.resolve(null)),
      [api, writable],
    ),
  );
  const next = action.data;
  const cards = [
    { kind: 'connection' as const, sum: connSum, req: conns },
    { kind: 'model' as const, sum: modelSum, req: models },
    { kind: 'profile' as const, sum: profileSum, req: profiles },
  ];

  const draftConns = conns.data?.items.filter(r => r.state === 'draft') ?? [];
  const draftModels = models.data?.items.filter(r => r.state === 'draft') ?? [];
  const draftProfiles = profiles.data?.items.filter(r => r.state === 'draft') ?? [];
  const firstDraft = draftConns[0] ?? draftModels[0] ?? draftProfiles[0] ?? null;
  const draftCount = draftConns.length + draftModels.length + draftProfiles.length;
  const hasExistingActive = Boolean(
    (connSum && connSum.active > 0) || (modelSum && modelSum.active > 0) || (profileSum && profileSum.active > 0),
  );
  return (
    <div>
      <div className="ai-breadcrumbs" aria-label="導覽路徑">
        <strong>AI Providers</strong>
      </div>
      <div className="ai-heading">
        <div>
          <h1>AI Providers</h1>
          <p className="ai-sub">
            依序設定連線、模型和 Profile。已啟用表示選定了版本，執行狀態與測試結果請分別查閱。
          </p>
        </div>
        <div className="ai-heading-actions">
          {writable && firstDraft && draftCount === 1 && (
            <Link className="button primary" href={`/ai-providers/${KIND_META[firstDraft.kind].section}/${firstDraft.id}`}>
              繼續編輯「{firstDraft.name}」
            </Link>
          )}
          {writable && draftCount > 1 && firstDraft && (
            <Link className="button primary" href={aiProvidersListPath(KIND_META[firstDraft.kind].section, { state: 'draft' })}>
              查看 {draftCount} 筆草稿
            </Link>
          )}
          {writable && draftCount === 0 && next && (
            <Link className={`button${hasExistingActive ? '' : ' primary'}`} href={aiProvidersNewPath(KIND_META[next].section)}>
              <Icon name="plus" />
              新增 {KIND_META[next].label}
            </Link>
          )}
          {writable && draftCount === 0 && !next && (
            action.phase === 'loading' ? (
              <span>正在確認可用版本…</span>
            ) : (
              <button className="button" onClick={action.refresh}>
                無法確認相依版本，重新查證
              </button>
            )
          )}
        </div>
      </div>

      <SectionTabs active="overview" counts={counts} />

      <div className="ai-panel-enter" key="overview">
        <div className="ai-stats">
          {cards.map(({ kind, sum, req }) => {
            const meta = KIND_META[kind];
            return (
              <Link key={kind} href={aiProvidersListPath(meta.section)} className="ai-card ai-stat">
                <div className="ai-stat-head">
                  <span>{meta.plural}</span>
                  <Icon name={meta.icon} />
                </div>
                {req.phase === 'loading' ? (
                  <div className="ai-skeleton" style={{ width: 56, height: 32, marginTop: 12 }} />
                ) : req.phase === 'error' ? (
                  <strong className="muted">—</strong>
                ) : (
                  <strong>
                    {sum?.loaded ?? 0}
                    {sum?.hasMore ? '+' : ''}
                  </strong>
                )}
                <p>
                  {req.phase === 'error'
                    ? '無法載入數量'
                    : sum
                      ? `${sum.active} 已啟用 · ${sum.draft} 草稿${sum.hasMore ? '（已載入頁）' : ''}`
                      : '載入中…'}
                </p>
              </Link>
            );
          })}
        </div>

        <div className="ai-section-header">
          <div>
            <h2>開始設定</h2>
            <p>先建立 Connection 服務端點與憑證，再加入 Model，最後於 Profile 組成工作流程。</p>
          </div>
        </div>

        <div className="ai-card ai-card-pad">
          {(['connection', 'model', 'profile'] as const).map((kind, i) => {
            const meta = KIND_META[kind];
            return (
              <div key={kind} className="ai-onboarding-row">
                <span className="ai-resource-icon sm">
                  <Icon name={meta.icon} />
                </span>
                <div className="ai-grow">
                  <strong>
                    {i + 1}. {meta.label}
                  </strong>
                  <p className="small muted">{meta.description}</p>
                </div>
                <Link className="button small-button" href={aiProvidersListPath(meta.section)}>
                  管理
                  <Icon name="chevron" />
                </Link>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
