import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { FormEvent, KeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import type { RuntimeConfig } from './config.ts';
import type { StatusController } from '../features/system/index.ts';
import type { CoreRegistryAPI } from '../features/core-registry/index.ts';
import { ServerStatus } from '../features/system/ui.ts';
import {
  browserStorage,
  clampSidebarWidth,
  DEFAULT_SIDEBAR_WIDTH,
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  readSidebarPrefs,
  writeSidebarPrefs,
} from '../infrastructure/preferences/theme.ts';
import { t } from '../shared/text.ts';
import { Link, useNavigate } from '../shared/navigation.tsx';
import { Icon, type IconName } from '../shared/ui/Icon.tsx';
import { useInformationDensity } from '../shared/ui/Information.tsx';
import { parseRoute } from './route.ts';
import { AICountsContext, EMPTY_SHARED_AI_COUNTS, type SharedAICounts } from '../shared/ai-counts.tsx';

type NavItem = { path: string; label: string; icon: IconName };
const AI_SUBNAV: readonly { path: string; key: keyof SharedAICounts; testId: string; label: string }[] = [
  { path: '/ai-providers/connections', key: 'connection', testId: 'connections', label: 'Connections' },
  { path: '/ai-providers/models', key: 'model', testId: 'models', label: 'Models' },
  { path: '/ai-providers/profiles', key: 'profile', testId: 'profiles', label: 'Profiles' },
  { path: '/ai-providers/strategies', key: 'strategy', testId: 'strategies', label: 'Strategies' },
];

export function Shell({
  config,
  status,
  location,
  children,
  uploadPanel,
  authSlot = null,
  coreRegistry = null,
  personalSession = null,
  aiCountsVersion = 0,
}: {
  config: RuntimeConfig;
  status: StatusController;
  location: string;
  children: ReactNode;
  uploadPanel: ReactNode;
  authSlot?: ReactNode;
  coreRegistry?: CoreRegistryAPI | null;
  personalSession?: string | null;
  aiCountsVersion?: number;
}) {
  const navigate = useNavigate();
  const { density } = useInformationDensity();
  const snapshot = useSyncExternalStore(status.subscribe, status.getSnapshot);
  const offlineMode = config.dataSource.mode === 'offline';
  const [mobile, setMobile] = useState(false);
  const [query, setQuery] = useState('');
  const [sidebarPrefs, setSidebarPrefs] = useState(() => readSidebarPrefs(browserStorage()));
  const [resizing, setResizing] = useState(false);
  const [aiExpanded, setAiExpanded] = useState(() => {
    const p = location.split('?')[0] ?? location;
    return p === '/ai-providers' || p.startsWith('/ai-providers/');
  });
  const [aiCounts, setAiCounts] = useState<SharedAICounts>(EMPTY_SHARED_AI_COUNTS);
  const dialog = useRef<HTMLDialogElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const prevPathnameRef = useRef<string>(location.split(/[?#]/, 1)[0] ?? location);
  const dragStartRef = useRef<{ x: number; width: number } | null>(null);

  const groups: { label: string; items: NavItem[] }[] = [
    { label: 'LIBRARY', items: [{ path: '/posts', label: t.posts, icon: 'grid' }, { path: '/favorites', label: '收藏', icon: 'heart' }, { path: '/tags', label: t.tags, icon: 'tag' }, { path: '/pools', label: t.pools, icon: 'folder' }] },
    { label: 'DISCOVER', items: [...(config.modules.search.enabled ? [{ path: '/search', label: t.search, icon: 'search' as const }] : []), { path: '/graph', label: '知識圖譜', icon: 'graph' }, { path: '/atlas', label: '向量地圖', icon: 'atlas' }] },
    { label: 'WORKSPACE', items: [...(config.modules.upload.enabled ? [{ path: '/upload', label: t.upload, icon: 'upload' as const }] : []), ...(config.modules.jobs.enabled ? [{ path: '/jobs', label: t.jobs, icon: 'jobs' as const }] : []), { path: '/review', label: '審核中心', icon: 'review' }, { path: '/history', label: '上傳歷史', icon: 'clock' }] },
    { label: 'SYSTEM', items: [{ path: '/ai-providers', label: 'AI Providers', icon: 'server' }, { path: '/system', label: t.system, icon: 'pulse' }, { path: '/settings', label: t.settings, icon: 'settings' }] },
  ];

  function updateSidebar(next: { width: number; collapsed: boolean }) {
    const clamped = { width: clampSidebarWidth(next.width), collapsed: next.collapsed };
    setSidebarPrefs(clamped);
    writeSidebarPrefs(clamped, browserStorage());
  }

  function close() { setMobile(false); }
  useEffect(() => {
    const element = dialog.current; if (!element) return;
    if (mobile && !element.open) element.showModal();
    if (!mobile && element.open) element.close();
  }, [mobile]);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 801px)');
    const onChange = () => {
      if (mq.matches && dialog.current?.open) {
        dialog.current.close();
        setMobile(false);
        document.getElementById('main-content')?.focus({ preventScroll: true });
      }
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  useEffect(() => { setMobile(false); }, [location]);

  // Only reset scroll position when the route pathname changes, not on tab/query changes.
  useEffect(() => {
    const nextPathname = location.split(/[?#]/, 1)[0] ?? location;
    if (nextPathname !== prevPathnameRef.current) {
      prevPathnameRef.current = nextPathname;
      const main = document.getElementById('main-content');
      main?.focus({ preventScroll: true });
      window.scrollTo({ top: 0 });
    }
  }, [location]);

  // Per-identity stable AI Providers counts: never reset to 0 while loading or navigating;
  // clear immediately on identity switch so private counts never leak across accounts.
  useEffect(() => {
    setAiCounts(EMPTY_SHARED_AI_COUNTS);
  }, [personalSession]);

  useEffect(() => {
    if (!coreRegistry || (config.dataSource.bffAuth === true && !personalSession)) {
      setAiCounts(EMPTY_SHARED_AI_COUNTS);
      return;
    }
    const ac = new AbortController();
    const toEntry = (r: { items: readonly unknown[]; next: string | null; total?: number }) =>
      r.total !== undefined
        ? Object.freeze({ count: r.total, hasMore: false })
        : Object.freeze({ count: r.items.length, hasMore: r.next !== null });
    void Promise.all([
      coreRegistry.listResources({ kind: 'connection' }, { signal: ac.signal }),
      coreRegistry.listResources({ kind: 'model' }, { signal: ac.signal }),
      coreRegistry.listResources({ kind: 'profile' }, { signal: ac.signal }),
      coreRegistry.listResources({ kind: 'strategy' }, { signal: ac.signal }),
    ]).then(([c, m, p, s]) => {
      if (ac.signal.aborted) return;
      setAiCounts(Object.freeze({
        connection: toEntry(c),
        model: toEntry(m),
        profile: toEntry(p),
        strategy: toEntry(s),
      }));
    }).catch(() => { /* Keep last confirmed counts; never flash 0 on transient error. */ });
    return () => ac.abort();
  }, [coreRegistry, config.dataSource.bffAuth, personalSession, aiCountsVersion]);

  function onResizePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = { x: e.clientX, width: sidebarPrefs.collapsed ? MIN_SIDEBAR_WIDTH : sidebarPrefs.width };
    setResizing(true);
  }
  function onResizePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!dragStartRef.current) return;
    const nextWidth = clampSidebarWidth(dragStartRef.current.width + (e.clientX - dragStartRef.current.x));
    updateSidebar({ width: nextWidth, collapsed: false });
  }
  function onResizePointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (!dragStartRef.current) return;
    dragStartRef.current = null;
    setResizing(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  }
  function onResizeKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const step = e.shiftKey ? 32 : 16;
    if (e.key === 'ArrowRight') { e.preventDefault(); updateSidebar({ width: sidebarPrefs.width + step, collapsed: false }); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); updateSidebar({ width: sidebarPrefs.width - step, collapsed: false }); }
    else if (e.key === 'Home') { e.preventDefault(); updateSidebar({ width: MIN_SIDEBAR_WIDTH, collapsed: false }); }
    else if (e.key === 'End') { e.preventDefault(); updateSidebar({ width: MAX_SIDEBAR_WIDTH, collapsed: false }); }
  }

  function search(event: FormEvent) {
    event.preventDefault();
    const target = pathname === '/favorites' ? '/favorites' : '/posts';
    navigate(`${target}${query ? `?tags=${encodeURIComponent(query.slice(0, coreRegistry ? 256 : 1024))}` : ''}`);
  }

  const pathname = location.split('?')[0] ?? location;
  const inAIProviders = pathname === '/ai-providers' || pathname.startsWith('/ai-providers/');
  const prevInAIRef = useRef(inAIProviders);
  useEffect(() => {
    if (inAIProviders && !prevInAIRef.current) {
      setAiExpanded(true);
    }
    prevInAIRef.current = inAIProviders;
  }, [inAIProviders]);
  const showAiSubnav = aiExpanded;
  const hideTopbarSearch = pathname === '/posts' || pathname === '/favorites';

  function nav(isMobile = false) {
    const collapsed = !isMobile && sidebarPrefs.collapsed;
    return <>
      <div className="sidebar-brand-row">
        <Link className="brand" href="/posts" onClick={close}>
          <span className="brand-mark">b</span>
          {!collapsed && <span>{config.app.name}<small>PRIVATE COLLECTION</small></span>}
        </Link>
        {!isMobile && (
          <button
            type="button"
            className="icon-button sidebar-collapse-btn"
            aria-label={collapsed ? '展開側邊欄' : '收合側邊欄'}
            aria-expanded={!collapsed}
            title={collapsed ? '展開側邊欄' : '收合側邊欄'}
            onClick={() => updateSidebar({ width: sidebarPrefs.width, collapsed: !sidebarPrefs.collapsed })}
          >
            <Icon name="chevron" />
          </button>
        )}
      </div>
      <nav className="sidebar-nav" aria-label="Main navigation">{groups.map((group) => <section className="nav-group" key={group.label}>
        {!collapsed && <h2>{group.label}</h2>}
        {group.items.map((item) => {
          const isActive = pathname === item.path
            || (item.path === '/ai-providers' && inAIProviders)
            || (item.path === '/system' && pathname === '/system/connection')
            || (item.path === '/settings' && pathname.startsWith('/settings/'))
            || (item.path === '/posts' && (location.startsWith('/posts/') || location.startsWith('/asset/')))
            || (item.path === '/jobs' && location.startsWith('/jobs/'))
            || (item.path === '/pools' && location.startsWith('/pools/'));
          return <div key={item.path}>
            <div className="nav-item-row">
              <Link
                href={item.path}
                onClick={close}
                title={collapsed ? item.label : undefined}
                className={`nav-item ${isActive ? 'active' : ''}`}
                aria-current={pathname === item.path ? 'page' : undefined}
              >
                <Icon name={item.icon} />
                {!collapsed && <span>{item.label}</span>}
                {!collapsed && item.path === '/upload' && <span className="nav-plus">+</span>}
              </Link>
              {!collapsed && item.path === '/ai-providers' && coreRegistry && (
                <button
                  type="button"
                  className={`icon-button nav-subtoggle${showAiSubnav ? ' expanded' : ''}`}
                  aria-label={showAiSubnav ? '收合 AI Providers 子選單' : '展開 AI Providers 子選單'}
                  aria-expanded={showAiSubnav}
                  onClick={() => setAiExpanded((v) => !v)}
                >
                  <Icon name="chevron" />
                </button>
              )}
            </div>
            {!collapsed && item.path === '/ai-providers' && coreRegistry && showAiSubnav && (
              <div className="nav-sublist" aria-label="AI Providers 類型">
                {AI_SUBNAV.map(sub => {
                  const subActive = pathname === sub.path || pathname.startsWith(sub.path + '/');
                  const count = aiCounts[sub.key];
                  return (
                    <Link
                      key={sub.path}
                      href={sub.path}
                      onClick={close}
                      className={`nav-subitem ${subActive ? 'active' : ''}`}
                      aria-current={pathname === sub.path ? 'page' : undefined}
                    >
                      <span>{sub.label}</span>
                      {count !== null && <span className="nav-count" data-testid={`nav-count-${sub.testId}`}>{count.count}{count.hasMore ? '+' : ''}</span>}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>;
        })}
      </section>)}</nav>
      {authSlot ?? (
        <div className="sidebar-bottom">
          <span className="workspace-avatar" title={offlineMode ? 'Offline workspace' : 'Local workspace'}>L</span>
          {!collapsed && <span>Local workspace<small>{offlineMode ? 'Offline / no account' : 'Live / local gateway'}</small></span>}
          {!collapsed && <span className="subtle-dot" />}
        </div>
      )}
    </>;
  }

  const routePage = parseRoute(location).page;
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
  const effectiveWidth = sidebarPrefs.collapsed ? 64 : sidebarPrefs.width;

  return <div
    className={`app-shell${sidebarPrefs.collapsed ? ' sidebar-collapsed' : ''}${resizing ? ' sidebar-resizing' : ''}`}
    style={{ ['--sidebar-width' as string]: `${effectiveWidth}px` }}
    data-information-density={density}
    data-image-workspace={routePage === 'post' || routePage === 'asset'}
  >
    <a className="skip-link" href="#main-content">{t.skip}</a>
    <aside className="sidebar" data-collapsed={sidebarPrefs.collapsed ? 'true' : 'false'}>
      {nav(false)}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="調整側邊欄寬度"
        aria-valuemin={MIN_SIDEBAR_WIDTH}
        aria-valuemax={MAX_SIDEBAR_WIDTH}
        aria-valuenow={sidebarPrefs.collapsed ? MIN_SIDEBAR_WIDTH : sidebarPrefs.width}
        tabIndex={0}
        className="sidebar-resizer"
        title="拖曳調整側邊欄寬度（雙擊重設）"
        onPointerDown={onResizePointerDown}
        onPointerMove={onResizePointerMove}
        onPointerUp={onResizePointerUp}
        onPointerCancel={onResizePointerUp}
        onKeyDown={onResizeKeyDown}
        onDoubleClick={() => updateSidebar({ width: DEFAULT_SIDEBAR_WIDTH, collapsed: false })}
      />
    </aside>
    <dialog ref={dialog} className="mobile-dialog" aria-label={t.menu} onClose={() => { setMobile(false); menuButton.current?.focus(); }} onClick={(event) => { if (event.target === event.currentTarget) close(); }}><div className="mobile-sidebar"><button className="icon-button mobile-close" aria-label={t.close} onClick={close}><Icon name="close" /></button>{nav(true)}</div></dialog>
    <div className="main-shell">
      <header className="topbar">
        <button ref={menuButton} className="icon-button menu-button" aria-label={t.menu} aria-expanded={mobile} onClick={() => setMobile(true)}><Icon name="menu" /></button>
        {!hideTopbarSearch && <form className="header-search" onSubmit={search}><Icon name="search" /><label className="sr-only" htmlFor="header-search">{t.nativeSearch}</label><input id="header-search" type="search" maxLength={coreRegistry?256:1024} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={pathname==='/favorites'?'搜尋我的收藏，例如 night':coreRegistry?'搜尋圖庫標籤，例如 landscape sunset':t.searchPlaceholder} /><button className="icon-button" aria-label={t.submitSearch}><Icon name="arrow" /></button></form>}
        <Link className="header-status-link" href="/system"><ServerStatus status={status} compact /></Link>
      </header>
      {banner && <div className={`offline-banner connection-banner banner-${offlineMode ? 'offline' : snapshot.state}`}><Icon name={offlineMode || snapshot.state === 'offline' ? 'offline' : 'server'} /><span role="status">{banner}</span>{!offlineMode && !authSlot && routePage !== 'connection' && <Link className="button small-button connection-banner-action" href="/system/connection"><Icon name="gear" />連線設定<Icon name="arrow" /></Link>}</div>}
      <main id="main-content" tabIndex={-1} className="main-content"><AICountsContext.Provider value={aiCounts}>{children}</AICountsContext.Provider></main>{uploadPanel}
    </div>
  </div>;
}
