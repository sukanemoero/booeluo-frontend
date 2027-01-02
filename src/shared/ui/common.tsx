import { createContext, useContext, type ReactNode } from 'react';
import type { AppError } from '../../core/errors.ts';
import { t } from '../text.ts';
import { Link, useLocation } from '../navigation.tsx';
import { Icon, type IconName } from './Icon.tsx';
import { BrandedLoading,usePagePresentation,usePrimaryPageLoading,type LoadingVariant } from './loading-motion.tsx';

type LoginHrefResolver = (returnTo: string) => string;
const LoginHrefContext = createContext<LoginHrefResolver | null>(null);
export function LoginHrefProvider({ loginHref, children }: { loginHref: LoginHrefResolver | null; children: ReactNode }) {
  return <LoginHrefContext.Provider value={loginHref}>{children}</LoginHrefContext.Provider>;
}

export function PageHeader({ eyebrow, title, description, action, headingLevel = 1 }: { eyebrow: string; title: string; description: string; action?: ReactNode; headingLevel?: 1 | 2 }) {
  const Heading = headingLevel === 2 ? 'h2' : 'h1';
  return <header className="page-header"><div><p className="eyebrow">{eyebrow}</p><Heading>{title}</Heading><p className="muted page-description">{description}</p></div>{action}</header>;
}
export type StatusTone = 'neutral' | 'offline' | 'good' | 'warning' | 'active' | 'error' | 'disabled' | 'unknown';
export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: StatusTone }) {
  return <span className={`badge badge-${tone}`}><span className="status-dot" aria-hidden="true" />{children}</span>;
}
/** Presentation only: the caller supplies both the observed state and its readable label. */
export function StatusIndicator({ tone, label }: { tone: StatusTone; label: string }) {
  return <Badge tone={tone}>{label}</Badge>;
}
export function EmptyState({ icon = 'image', title = t.noData, description = t.noDataHelp, action }: { icon?: IconName; title?: string; description?: string; action?: ReactNode }) {
  return <div className="empty-state"><span className="empty-icon"><Icon name={icon} /></span><h2>{title}</h2><p>{description}</p>{action}</div>;
}
export function AuthRequiredState({
  loginHref,
  securityBlocked = false,
  onRecheck,
  title = '需要登入才能檢視此頁面',
}: {
  loginHref: string;
  securityBlocked?: boolean;
  onRecheck?: () => void;
  title?: string;
}) {
  return <section className="offline-state" aria-label="需要登入" data-testid="auth-required-state">
    <div className="empty-icon"><Icon name="shield" /></div>
    <Badge tone={securityBlocked ? 'error' : 'warning'}>{securityBlocked ? '驗證服務暫時離線' : '需要登入'}</Badge>
    <h1>{title}</h1>
    <p>{securityBlocked
      ? '目前無法連線至 Security (OIDC) 驗證服務，暫時無法啟動新登入。請先確認系統狀態，或稍後重新檢查。'
      : '請先透過 OIDC 帳號登入；登入完成後會自動返回您原本開啟的頁面。'}</p>
    <div className="button-row">
      {securityBlocked ? (
        <button type="button" className="button primary" disabled aria-disabled="true">登入暫不可用</button>
      ) : (
        <a className="button primary" href={loginHref}>前往登入</a>
      )}
      {onRecheck && <button type="button" className="button" onClick={onRecheck}><Icon name="refresh" />重新檢查登入狀態</button>}
      <Link className="text-link" href="/system">{t.system}<Icon name="arrow" /></Link>
    </div>
  </section>;
}
export function OfflineState({ error, retry, compact = false }: { error?: AppError; retry?: () => void; compact?: boolean }) {
  const loginHref = useContext(LoginHrefContext);
  const location = useLocation();
  const code = error?.code;
  const offline = !error || code === 'offline';
  const unauthenticated = code === 'unauthenticated';
  const forbidden = code === 'forbidden';
  const unsupported = code === 'unsupported';
  const timeout = code === 'timeout';
  const rateLimited = code === 'rate_limited';

  const badgeTone: StatusTone = offline ? 'offline'
    : unauthenticated || forbidden ? 'warning'
    : unsupported ? 'neutral'
    : 'error';
  const badgeLabel = offline ? t.backendOffline
    : unauthenticated ? '需要登入'
    : forbidden ? '權限不足'
    : unsupported ? '尚未支援'
    : timeout ? '連線逾時'
    : rateLimited ? '請求過於頻繁'
    : '服務暫時異常';
  const heading = offline ? (error?.message === 'No backend adapter is installed.' ? t.unavailable : '無法連線至後端服務')
    : unauthenticated ? '尚未登入或工作階段已過期'
    : forbidden ? '目前帳號缺少存取權限'
    : unsupported ? '目前環境不支援此功能'
    : timeout ? '後端回應逾時'
    : rateLimited ? '暫時超出請求頻率限制'
    : '後端服務暫時無法完成請求';
  const text = offline ? (error?.message ?? t.noAdapter)
    : unauthenticated ? '請先登入或重新驗證工作階段；登入後將返回目前頁面。'
    : forbidden ? (error?.message && !error.message.includes('Gateway 憑證') ? error.message : '後端服務運作正常，但目前帳號沒有權限存取此資源。請確認帳號權限或聯絡管理員。')
    : unsupported ? '目前版本或部署設定尚未開放此操作。'
    : `${error?.message || '後端服務暫時發生錯誤。'} 這屬於暫時性服務異常，並非帳號登出或權限問題；請稍後重試或查看系統狀態。`;

  return <section className={`offline-state ${compact ? 'compact' : ''}`} aria-label={heading} data-error-kind={code ?? 'offline'}>
    <div className="empty-icon"><Icon name={offline ? 'offline' : unauthenticated || forbidden ? 'shield' : 'server'} /></div>
    <Badge tone={badgeTone}>{badgeLabel}</Badge>
    <h2>{heading}</h2><p>{text}</p>
    {error && <code className="error-code">{error.code === 'offline' && error.message === 'No backend adapter is installed.' ? 'BACKEND_ADAPTER_NOT_INSTALLED' : error.code.toUpperCase()}</code>}
    <div className="button-row">
      {unauthenticated && loginHref && <a className="button primary" href={loginHref(location)}>前往登入</a>}
      {retry && <button className={`button${!unauthenticated ? ' primary' : ''}`} onClick={retry}><Icon name="refresh" />{unauthenticated ? '重新檢查登入' : forbidden ? '重新檢查權限' : t.retry}</button>}
      {forbidden && <Link className="text-link" href="/settings/account">帳號管理<Icon name="arrow" /></Link>}
      <Link className="text-link" href="/system">{t.system}<Icon name="arrow" /></Link>
    </div>
  </section>;
}
export function Loading({variant,primary=false}:{variant?:LoadingVariant;primary?:boolean}={}) { const page=usePagePresentation(); usePrimaryPageLoading(primary); return <BrandedLoading variant={variant??page.variant}/>; }
export function Notice({ children }: { children: ReactNode }) { return <div className="notice"><Icon name="shield" /><p>{children}</p></div>; }
export function DisabledPage() { return <EmptyState icon="settings" title={t.disabledPage} description={t.configRestart} action={<Link className="button" href="/posts">{t.back}</Link>} />; }
export function NotFound() { return <EmptyState title={t.notFound} description="404" action={<Link className="button" href="/posts">{t.back}</Link>} />; }
export function formatBytes(value: number): string { if (value < 1024) return `${value} B`; if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} KiB`; return `${(value / 1024 ** 2).toFixed(1)} MiB`; }
