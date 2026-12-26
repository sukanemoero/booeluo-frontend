import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { RuntimeConfig } from './config.ts';
import type { StatusController } from '../features/system/index.ts';
import { ServerStatus } from '../features/system/ui.ts';
import { t } from '../shared/text.ts';
import { Link, useNavigate } from '../shared/navigation.tsx';
import { Icon, type IconName } from '../shared/ui/Icon.tsx';
import { useInformationDensity } from '../shared/ui/Information.tsx';
import { parseRoute } from './route.ts';
type NavItem = { path: string; label: string; icon: IconName };
export function Shell({ config, status, location, children, uploadPanel, authSlot = null }: { config: RuntimeConfig; status: StatusController; location: string; children: ReactNode; uploadPanel: ReactNode; authSlot?: ReactNode }) {
  const navigate = useNavigate();
  const { density } = useInformationDensity();
  const snapshot = useSyncExternalStore(status.subscribe, status.getSnapshot);
  const offlineMode = config.dataSource.mode === 'offline';
  const [mobile, setMobile] = useState(false);
  const [query, setQuery] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const groups: { label: string; items: NavItem[] }[] = [
    { label: 'LIBRARY', items: [{ path: '/posts', label: t.posts, icon: 'grid' }, { path: '/favorites', label: '收藏', icon: 'heart' }, { path: '/tags', label: t.tags, icon: 'tag' }, { path: '/pools', label: t.pools, icon: 'folder' }] },
    { label: 'DISCOVER', items: [...(config.modules.search.enabled ? [{ path: '/search', label: t.search, icon: 'search' as const }] : []), {path:'/graph',label:'知識圖譜',icon:'search'}, {path:'/atlas',label:'向量地圖',icon:'grid'}] },
    { label: 'WORKSPACE', items: [...(config.modules.upload.enabled ? [{ path: '/upload', label: t.upload, icon: 'upload' as const }] : []), ...(config.modules.jobs.enabled ? [{ path: '/jobs', label: 'Processing', icon: 'jobs' as const }] : []), {path:'/review',label:'審核中心',icon:'jobs'}, { path: '/history', label: '上傳歷史', icon: 'clock' }] },
    { label: 'SYSTEM', items: [{ path: '/ai-providers', label: 'AI Providers', icon: 'server' }, { path: '/system', label: t.system, icon: 'server' }, { path: '/settings', label: t.settings, icon: 'settings' }] },
  ];
  function close() { setMobile(false); }
  useEffect(() => {
    const element = dialog.current; if (!element) return;
    if (mobile && !element.open) element.showModal();
    if (!mobile && element.open) element.close();
  }, [mobile]);
  useEffect(() => { setMobile(false); }, [location]);
  useEffect(() => { const main = document.getElementById('main-content'); main?.focus({ preventScroll: true }); window.scrollTo({ top: 0 }); }, [location]);
  function search(event: FormEvent) { event.preventDefault(); navigate(`/posts${query ? `?tags=${encodeURIComponent(query.slice(0, 1024))}` : ''}`); }
  function nav() {
    return <>
      <Link className="brand" href="/posts" onClick={close}><span className="brand-mark">b</span><span>{config.app.name}<small>PRIVATE COLLECTION</small></span></Link>
      <nav aria-label="Main navigation">{groups.map((group) => <section className="nav-group" key={group.label}>
        <h2>{group.label}</h2>
        {group.items.map((item) => <Link key={item.path} href={item.path} onClick={close} className={`nav-item ${location.split('?')[0] === item.path || (item.path === '/ai-providers' && location.startsWith('/ai-providers/')) || (item.path === '/system' && location.split('?')[0] === '/system/connection') || (item.path === '/posts' && (location.startsWith('/posts/') || location.startsWith('/asset/'))) || (item.path === '/jobs' && location.startsWith('/jobs/')) || (item.path === '/pools' && location.startsWith('/pools/')) ? 'active' : ''}`} aria-current={location.split('?')[0] === item.path ? 'page' : undefined}>
          <Icon name={item.icon} /><span>{item.label}</span>{item.path === '/upload' && <span className="nav-plus">+</span>}
        </Link>)}
      </section>)}</nav>
      {authSlot ?? <div className="sidebar-bottom"><span className="workspace-avatar">L</span><span>Local workspace<small>{offlineMode ? 'Offline / no account' : 'Live / local gateway'}</small></span><span className="subtle-dot" /></div>}
    </>;
  }
  const routePage=parseRoute(location).page;
  const serviceState = (id: 'security' | 'core' | 'backend') => snapshot.services.find(s => s.id === id)?.state;
  const coreOnline = serviceState('core') === 'online';
  const backendDown = serviceState('backend') === 'offline';
  const securityDown = serviceState('security') === 'offline';
  const banner = offlineMode ? '離線模式'
    : securityDown ? 'Security 無法連線（新登入已封鎖）'
    : backendDown && coreOnline ? 'Backend 暫時離線（Core 仍可用）'
    : snapshot.state === 'offline' ? '後端未連線'
    : snapshot.state === 'degraded' ? '後端部分功能受限'
    : snapshot.state === 'unknown' ? (snapshot.checking ? '正在檢查後端' : '尚未確認後端狀態')
    : null;
  return <div className="app-shell" data-information-density={density} data-image-workspace={routePage==='post'||routePage==='asset'}>
    <a className="skip-link" href="#main-content">{t.skip}</a>
    <aside className="sidebar">{nav()}</aside>
    <dialog ref={dialog} className="mobile-dialog" aria-label={t.menu} onClose={() => { setMobile(false); menuButton.current?.focus(); }} onClick={(event) => { if (event.target === event.currentTarget) close(); }}><div className="mobile-sidebar"><button className="icon-button mobile-close" aria-label={t.close} onClick={close}><Icon name="close" /></button>{nav()}</div></dialog>
    <div className="main-shell">
      <header className="topbar">
        <button ref={menuButton} className="icon-button menu-button" aria-label={t.menu} aria-expanded={mobile} onClick={() => setMobile(true)}><Icon name="menu" /></button>
        <form className="header-search" onSubmit={search}><Icon name="search" /><label className="sr-only" htmlFor="header-search">{t.nativeSearch}</label><input id="header-search" type="search" maxLength={1024} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t.searchPlaceholder} /><button className="icon-button" aria-label={t.submitSearch}><Icon name="arrow" /></button></form>
        <Link className="header-status-link" href="/system"><ServerStatus status={status} compact /></Link>
      </header>
      {banner && <div className={`offline-banner connection-banner banner-${offlineMode ? 'offline' : snapshot.state}`}><Icon name={offlineMode || snapshot.state === 'offline' ? 'offline' : 'server'} /><span role="status">{banner}</span>{!offlineMode && !authSlot && routePage !== 'connection' && <Link className="button small-button connection-banner-action" href="/system/connection"><Icon name="gear" />連線設定<Icon name="arrow" /></Link>}</div>}
      <main id="main-content" tabIndex={-1} className="main-content">{children}</main>{uploadPanel}
    </div>
  </div>;
}
