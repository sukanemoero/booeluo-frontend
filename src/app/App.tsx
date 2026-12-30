import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from '../shared/navigation.tsx';
import { DisabledPage, Loading, NotFound } from '../shared/ui/common.tsx';
import { ErrorBoundary } from '../shared/ui/ErrorBoundary.tsx';
import { ViewerRouteFrame,ViewerBackLink } from '../features/image-viewer/ui.ts';
import { RecoveryProvider,ProcessingWorkspace } from '../features/image-recovery/ui.ts';
import { InformationDensityProvider } from '../shared/ui/Information.tsx';
import { browserStorage, readTheme, resetTheme, writeTheme, type Theme } from '../infrastructure/preferences/theme.ts';
import { UploadPanel } from '../features/upload/ui.ts';
import { AuthStatusBar, AccountWorkspace } from '../features/auth/ui.ts';
const CoreRegistryPanel = lazy(() => import('../features/core-registry/ui.ts').then((m) => ({ default: m.CoreRegistryPanel })));
const AIProvidersWorkspace = lazy(() => import('../features/ai-providers/ui.ts').then((m) => ({ default: m.AIProvidersWorkspace })));
import { deletionVisibility,emptyDeletionRecords,type ContentRatingDisplay } from '../features/library/index.ts';
import type { Job } from '../features/jobs/index.ts';
import { Shell } from './Shell.tsx';
import { SettingsPage } from './SettingsPage.tsx';
import type { AppScope } from './composition.ts';
import { parseRoute,routePresentation } from './route.ts';
const PostsPage = lazy(() => import('../features/library/ui.ts').then((m) => ({ default: m.PostsPage })));
const PostDetailPage = lazy(() => import('../features/library/ui.ts').then((m) => ({ default: m.PostDetailPage })));
const TagsPage = lazy(() => import('../features/library/ui.ts').then((m) => ({ default: m.TagsPage })));
const PoolsPage = lazy(() => import('../features/library/ui.ts').then((m) => ({ default: m.PoolsPage })));
const PoolDetailPage = lazy(() => import('../features/library/ui.ts').then(m=>({default:m.PoolDetailPage})));
const AssetDetailPage = lazy(() => import('../features/analysis/ui.ts').then(m=>({default:m.AssetDetailPage})));
const HistoryPage = lazy(() => import('../features/library/ui.ts').then((m) => ({ default: m.HistoryPage })));
const UploadPage = lazy(() => import('../features/upload/ui.ts').then((m) => ({ default: m.UploadPage })));
const SearchPage = lazy(() => import('../features/search/ui.ts').then((m) => ({ default: m.SearchPage })));
const LiveSearchPage = lazy(() => import('../features/search/ui.ts').then((m) => ({ default: m.LiveSearchPage })));
const LiveAnalysisPanel = lazy(() => import('../features/analysis/ui.ts').then((m) => ({ default: m.LiveAnalysisPanel })));
const AnalysisPanel = lazy(() => import('../features/analysis/ui.ts').then((m) => ({ default: m.AnalysisPanel })));
const JobsPage = lazy(() => import('../features/jobs/ui.ts').then((m) => ({ default: m.JobsPage })));
const ProcessingAdvancedControls = lazy(()=>import('../features/analysis/ui.ts').then(m=>({default:m.ProcessingAdvancedControls})));
const JobDetailPage = lazy(() => import('../features/jobs/ui.ts').then((m) => ({ default: m.JobDetailPage })));
const ConnectionPage = lazy(() => import('../features/connection/ui.ts').then(m => ({ default: m.ConnectionPage })));
const SystemPage = lazy(() => import('../features/system/ui.ts').then((m) => ({ default: m.SystemWorkspace })));
const GraphPage = lazy(()=>import('../features/graph/ui.ts').then(m=>({default:m.GraphPage})));
const AtlasPage = lazy(()=>import('../features/atlas/ui.ts').then(m=>({default:m.AtlasPage})));
const ReviewPage = lazy(()=>import('../features/review/ui.ts').then(m=>({default:m.ReviewPage})));
const noDeletionSubscribe=()=>()=>{};
const noDeletionSnapshot=()=>emptyDeletionRecords;
export function App({ scope }: { scope: AppScope }) {
  const location = useLocation();
  const navigate = useNavigate();
  const route = parseRoute(location);
  const { config } = scope;
  const health = useSyncExternalStore(scope.status.subscribe, scope.status.getSnapshot);
  const authSession = useSyncExternalStore(scope.auth.subscribe,scope.auth.getSnapshot);
  const personalSession = authSession.authenticated?authSession.user?.sub??null:null;
  const deletionRecords=useSyncExternalStore(scope.deletion?.subscribe??noDeletionSubscribe,scope.deletion?.getSnapshot??noDeletionSnapshot);
  const [theme, setTheme] = useState<Theme>(() => readTheme(config.app.theme, browserStorage()));
  const [aiCountsVersion, setAiCountsVersion] = useState(0);
  // Display preferences are local to this document except theme. The separate Core analysis preference is account-scoped.
  const [ratingDisplay, setRatingDisplay] = useState<ContentRatingDisplay>('show');
  const ratingDisplayProps = { ratingDisplay, onRatingDisplayChange: setRatingDisplay };
  useEffect(() => {
    if (config.dataSource.mode === 'live' && config.dataSource.bffAuth === true) {
      void scope.auth.check();
    }
  }, [scope.auth, config.dataSource.mode, config.dataSource.bffAuth]);
  useEffect(() => {
    if (config.dataSource.mode !== 'live') {
      void scope.status.check();
      return () => scope.status.cancelCheck();
    }
    const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(window.location.hostname);
    const refresh = () => {
      if (document.hidden || (!loopback && !navigator.onLine)) {
        scope.status.cancelCheck();
      } else if (!scope.status.getSnapshot().checking) {
        void scope.status.check();
      }
    };
    refresh();
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener('online', refresh);
    window.addEventListener('offline', refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      scope.status.cancelCheck();
    };
  }, [scope.status, config.dataSource.mode]);
  useEffect(() => { if (route.page === 'home') navigate(config.app.initialRoute, true); }, [route.page, config.app.initialRoute, navigate]);
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => { document.documentElement.dataset.theme = theme === 'system' ? media.matches ? 'dark' : 'light' : theme; };
    apply(); media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);
  useEffect(() => { document.title = `${config.app.name} / ${config.dataSource.mode === 'offline' ? 'Offline' : 'Live'}`; }, [config.app.name, config.dataSource.mode]);
  function changeTheme(next: Theme) { setTheme(next); writeTheme(next, browserStorage()); }
  function renderJob(job:Job,onBusyChange:(busy:boolean)=>void,onChanged:()=>void){return <ErrorBoundary><Suspense fallback={<Loading variant="monogram"/>}><JobDetailPage key={job.id} api={scope.jobs} events={scope.events} id={job.id} expected={job} embedded onBusyChange={onBusyChange} onChanged={onChanged} maintenance={scope.jobMaintenance} adminWrites={scope.adminWrites} ratingDisplay={ratingDisplay} deletion={scope.deletion}/></Suspense></ErrorBoundary>;}
  function page(location: string) {
    const route = parseRoute(location);
    switch (route.page) {
      case 'home': return <Loading primary />;
      case 'posts':
      case 'favorites': return <PostsPage key={JSON.stringify([personalSession, location, config.modules.library.pageSize])} api={scope.library} limit={config.modules.library.pageSize} tags={route.tags} favorites={route.page === 'favorites'} canUpload={config.modules.upload.enabled} initialSize={config.modules.library.thumbnailSize} {...ratingDisplayProps} deletion={scope.deletion} />;
      case 'post': {
        const ref = { instanceId: route.instanceId, postId: route.postId };
        return <PostDetailPage key={location} api={scope.library} refId={ref} ratingDisplay={ratingDisplay} deletion={scope.deletion} favoritedBy={scope.favoritedBy} hasLiveAnalysis={!!scope.liveAnalysis} readImage={scope.assetViewer} analysis={(tab,asset)=>scope.liveAnalysis?<LiveAnalysisPanel key={asset?asset.assetId+':'+asset.contentRevision:'none'} api={scope.liveAnalysis} asset={asset} tab={tab} ratingDisplay={ratingDisplay} corrections={scope.corrections} readImage={scope.assetViewer} deletion={scope.deletion}/>:scope.analysis&&tab==='evidence'?<AnalysisPanel api={scope.analysis} post={ref}/>:null} />;
      }
      case 'tags': return <TagsPage api={scope.library} limit={config.modules.library.pageSize} />;
      case 'pools': return <PoolsPage api={scope.library} limit={config.modules.library.pageSize} />;
      case 'pool': return <PoolDetailPage key={route.id} id={route.id} api={scope.library} initialSize={config.modules.library.thumbnailSize} {...ratingDisplayProps} deletion={scope.deletion}/>;
      case 'asset': return scope.liveAnalysis ? <AssetDetailPage key={location} library={scope.library} readImage={scope.assetViewer} api={scope.liveAnalysis} id={route.id} revision={route.revision} deletion={scope.deletion} ratingDisplay={ratingDisplay} corrections={scope.corrections}/> : <DisabledPage/>;
      case 'history': return <HistoryPage api={scope.library} limit={config.modules.library.pageSize} />;
      case 'upload': return config.modules.upload.enabled ? <UploadPage analysisBatch={personalSession ? scope.analysisBatch : null} queue={scope.queue} api={scope.upload} config={config.modules.upload} analysisEnabled={config.modules.analysis.enabled} planCatalog={health.uploadPlans ?? null} readReceiptJob={scope.jobs.getJob} readImage={scope.uploadViewer} ratingDisplay={ratingDisplay} deletion={scope.deletion} /> : <DisabledPage />;
      case 'search': return scope.liveSearch ? <LiveSearchPage key={`${personalSession ?? 'anon'}:${location}`} api={scope.liveSearch} coreRegistry={scope.coreRegistry} personalSession={personalSession} library={scope.library} limit={config.modules.search.pageSize} location={location} assetViewer={scope.assetViewer} ratingDisplay={ratingDisplay} deletion={scope.deletion} /> : scope.search ? <SearchPage api={scope.search} /> : <DisabledPage />;
      case 'jobs': return config.modules.jobs.enabled ? <JobsPage renderJob={renderJob} api={scope.jobs} limit={config.modules.jobs.pageSize} assetViewer={scope.assetViewer} ratingDisplay={ratingDisplay} deletion={scope.deletion} /> : <DisabledPage />;
      case 'processing': return config.modules.jobs.enabled?<ProcessingWorkspace key={location} assetId={route.assetId} revision={route.revision} back={<ViewerBackLink fallbackHref='/jobs' returnLabel='返回圖片檢視'>返回 Processing</ViewerBackLink>} renderJob={renderJob} readImage={scope.assetViewer} ratingDisplay={ratingDisplay} locallyBlocked={deletionVisibility(deletionRecords,null,route.assetId)!=='visible'} {...(scope.liveAnalysis?{renderAdvanced:(onBusyChange:(busy:boolean)=>void,onChanged:()=>void)=><Suspense fallback={<Loading/>}><ProcessingAdvancedControls api={scope.liveAnalysis!} id={route.assetId} revision={route.revision} onBusyChange={onBusyChange} onChanged={onChanged}/></Suspense>}: {})}/>:<DisabledPage/>;
      case 'job': return config.modules.jobs.enabled ? <JobDetailPage key={location} initialTab={route.tab} api={scope.jobs} events={scope.events} id={route.jobId} maintenance={scope.jobMaintenance} adminWrites={scope.adminWrites} assetViewer={scope.assetViewer} ratingDisplay={ratingDisplay} deletion={scope.deletion} /> : <DisabledPage />;
      case 'graph': return <GraphPage key={location} initialNode={route.node} adminWrites={scope.adminWrites} api={scope.deferred.graph.kind==='implemented'?scope.deferred.graph.port:null}/>;
      case 'atlas': return <AtlasPage adminWrites={scope.adminWrites} api={scope.deferred.atlas.kind==='implemented'?scope.deferred.atlas.port:null}/>;
      case 'review': return <ReviewPage api={scope.deferred.review.kind==='implemented'?scope.deferred.review.port:null} adminWrites={scope.adminWrites} graph={scope.deferred.graph.kind==='implemented'?scope.deferred.graph.port:null} assetViewer={scope.assetViewer} ratingDisplay={ratingDisplay} deletion={scope.deletion}/>;
      case 'ai-providers': return <AIProvidersWorkspace
        key={personalSession ?? 'anonymous'}
        api={scope.coreRegistry}
        credentials={scope.credentials}
        routeView={route.view}
        section={route.view === 'overview' ? undefined : route.section}
        resourceId={route.view === 'detail' ? route.id : undefined}
        initialTab={route.view === 'detail' || route.view === 'new' ? route.tab : undefined}
        initialQuery={route.view === 'list' ? route.q : undefined}
        initialState={route.view === 'list' ? route.state : undefined}
        onCountsChanged={() => setAiCountsVersion(v => v + 1)}
      />;
      case 'system': return <SystemPage status={scope.status} operations={scope.operations} maintenance={scope.operationsMaintenance} managedAI={scope.managedAI} capabilityCatalog={scope.capabilities} coreRegistryPanel={scope.coreRegistry ? <Suspense fallback={<Loading />}><CoreRegistryPanel api={scope.coreRegistry} /></Suspense> : null} />;
      case 'connection': return <ConnectionPage api={scope.connection} getApplyBlock={scope.connectionApplyBlock} health={health.state} checking={health.checking} checkedAt={health.checkedAt} />;
      case 'settings': return <SettingsPage accountPanel={personalSession && scope.accounts && authSession.audiences.core.available &&
        authSession.audiences.core.scopes.includes('core.library.read') ? <AccountWorkspace
          key={JSON.stringify([personalSession, authSession.audiences.core.scopes])} api={scope.accounts}
          adminScope={authSession.audiences.core.scopes.includes('core.accounts.admin')}
          stepUp={scope.auth.loginHref('/settings') + '&step_up=1'} /> : null} coreRegistry={scope.coreRegistry} personalSession={personalSession} config={config} theme={theme} onTheme={changeTheme} {...ratingDisplayProps} onReset={() => { resetTheme(browserStorage()); setTheme(config.app.theme); }} />;
      case 'not-found': return <NotFound />;
    }
  }
  return <RecoveryProvider key={personalSession??'anonymous'} api={scope.recovery} enabled={config.modules.jobs.enabled}><InformationDensityProvider><Shell config={config} status={scope.status} location={location} coreRegistry={scope.coreRegistry} personalSession={personalSession} aiCountsVersion={aiCountsVersion} authSlot={config.dataSource.mode === 'live' && config.dataSource.bffAuth === true ? <AuthStatusBar auth={scope.auth} readName={scope.accountName} returnTo={location} /> : null} uploadPanel={config.modules.upload.enabled && route.page !== 'upload' ? <UploadPanel queue={scope.queue} /> : null}><ViewerRouteFrame presentation={routePresentation} renderPage={path=><ErrorBoundary key={`${personalSession ?? 'anon'}:${parseRoute(path).page}`}><Suspense fallback={<Loading primary />}>{page(path)}</Suspense></ErrorBoundary>}/></Shell></InformationDensityProvider></RecoveryProvider>;
}
