import type { ReactNode } from 'react';
import type { AppError } from '../../core/errors.ts';
import { t } from '../text.ts';
import { Link } from '../navigation.tsx';
import { Icon, type IconName } from './Icon.tsx';
import { BrandedLoading,usePagePresentation,usePrimaryPageLoading,type LoadingVariant } from './loading-motion.tsx';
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
export function OfflineState({ error, retry, compact = false }: { error?: AppError; retry?: () => void; compact?: boolean }) {
  const offline = !error || error.code === 'offline';
  const text = offline ? (error?.message ?? t.noAdapter) : error.code === 'unsupported' ? '目前版本尚未支援此操作。' : error.code === 'forbidden' || error.code === 'unauthenticated' ? '缺少必要的後端授權或 Gateway 憑證無效。' : error.message;
  return <section className={`offline-state ${compact ? 'compact' : ''}`} aria-label={t.unavailable}>
    <div className="empty-icon"><Icon name={offline ? 'offline' : 'server'} /></div>
    <Badge tone={offline ? 'offline' : 'neutral'}>{offline ? t.backendOffline : error.code === 'unsupported' ? '尚未支援' : '請求未完成'}</Badge>
    <h2>{t.unavailable}</h2><p>{text}</p>
    {error && <code className="error-code">{error.code === 'offline' && error.message === 'No backend adapter is installed.' ? 'BACKEND_ADAPTER_NOT_INSTALLED' : error.code.toUpperCase()}</code>}
    <div className="button-row">{retry && <button className="button" onClick={retry}><Icon name="refresh" />{t.retry}</button>}<Link className="text-link" href="/system">{t.system}<Icon name="arrow" /></Link></div>
  </section>;
}
export function Loading({variant,primary=false}:{variant?:LoadingVariant;primary?:boolean}={}) { const page=usePagePresentation(); usePrimaryPageLoading(primary); return <BrandedLoading variant={variant??page.variant}/>; }
export function Notice({ children }: { children: ReactNode }) { return <div className="notice"><Icon name="shield" /><p>{children}</p></div>; }
export function DisabledPage() { return <EmptyState icon="settings" title={t.disabledPage} description={t.configRestart} action={<Link className="button" href="/posts">{t.back}</Link>} />; }
export function NotFound() { return <EmptyState title={t.notFound} description="404" action={<Link className="button" href="/posts">{t.back}</Link>} />; }
export function formatBytes(value: number): string { if (value < 1024) return `${value} B`; if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} KiB`; return `${(value / 1024 ** 2).toFixed(1)} MiB`; }
