import { useSyncExternalStore } from 'react';
import { t } from '../../shared/text.ts';
import { Badge, Notice, PageHeader } from '../../shared/ui/common.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import type { StatusController } from './status.ts';
const labels = { offline: t.offline, online: t.online, degraded: t.degraded, unknown: t.unknown };
export function ServerStatus({ status, compact = false }: {
  status: StatusController;
  compact?: boolean;
}) {
  const snapshot = useSyncExternalStore(status.subscribe, status.getSnapshot);
  return <span className={`server-status ${compact ? 'compact-status' : ''}`} data-testid="server-status">
    <span className="status-caption">Server status</span>
    <Badge tone={snapshot.state === 'offline' ? 'offline' : snapshot.state === 'online' ? 'good' : 'neutral'}>{labels[snapshot.state]}</Badge>
  </span>;
}
export function SystemPage({ status }: {
  status: StatusController;
}) {
  const snapshot = useSyncExternalStore(status.subscribe, status.getSnapshot);
  const serviceLabels = { processing: 'Processing API', booru: 'Moebooru', scanner: 'Security scanner', workers: 'Workers / Queue', ai: 'AI Providers' };
  return <>
    <PageHeader eyebrow="SYSTEM / OVERVIEW" title={t.system} description={t.statusDescription} action={<button className="button" disabled={snapshot.checking} onClick={() => { void status.check(); }}>
      <Icon name="refresh" />
      {snapshot.checking ? t.checking : t.refresh}
    </button>} />

    <section className="connection-panel panel">
      <div className="connection-icon"><Icon name="offline" /></div>
      <div>
        <p className="eyebrow">BACKEND CONNECTION</p>
        <h2>{labels[snapshot.state]}</h2>
        <p>{t.statusExplain}</p>
        <code>{snapshot.reason === 'adapter_not_installed' ? 'BACKEND_ADAPTER_NOT_INSTALLED' : snapshot.reason.toUpperCase()}</code>
      </div>
      <Badge tone="offline">{t.noProbe}</Badge>
    </section>

    <div className="status-grid">
      <section className="panel service-card">
        <div className="service-title">
          <Icon name="grid" />
          <h2>Frontend</h2>
        </div>
        <Badge tone="good">{t.frontendReady}</Badge>
        <p>{t.operational}</p>
        <small>Browser UI / React + TypeScript</small>
      </section>
      {snapshot.services.map((service) => <section className="panel service-card" key={service.id}>
        <div className="service-title">
          <Icon name={service.id === 'scanner' ? 'shield' : 'server'} />
          <h2>{serviceLabels[service.id]}</h2>
        </div>
        <Badge>{labels[service.state]}</Badge>
        <p>{t.noMetrics}</p>
        <small>{service.reason}</small>
      </section>)}
    </div>

    <section className="panel metric-panel">
      <div>
        <span>{t.lastCheck}</span>
        <strong>{snapshot.checkedAt ? new Date(snapshot.checkedAt).toLocaleTimeString('zh-TW', { hour12: false }) : t.notYet}</strong>
      </div>
      <div>
        <span>Queue depth</span>
        <strong>—</strong>
      </div>
      <div>
        <span>API latency</span>
        <strong>—</strong>
      </div>
      <div>
        <span>Storage capacity</span>
        <strong>—</strong>
      </div>
    </section>
    <Notice>{t.safetyNote}</Notice>
  </>;
}
