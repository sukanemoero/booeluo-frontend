import { Notice, PageHeader } from '../../shared/ui/common.tsx';
import type { CredentialsAPI } from '../../infrastructure/http/credentials.ts';
import type { CoreRegistryAPI } from '../core-registry/index.ts';
import { RuntimeMonitorProvider } from './RuntimeMonitorProvider.tsx';
import { OverviewView } from './OverviewView.tsx';
import { ResourceListView } from './ResourceListView.tsx';
import { ResourceDetailView } from './ResourceDetailView.tsx';
import type { AIProvidersDetailTab, AIProvidersFilterState, AIProvidersSection } from './types.ts';
import './ai-providers.css';

export type AIProvidersWorkspaceProps = {
  api: CoreRegistryAPI | null;
  credentials?: CredentialsAPI | null;
  routeView?: 'overview' | 'list' | 'new' | 'detail';
  section?: AIProvidersSection | undefined;
  resourceId?: number | undefined;
  initialTab?: AIProvidersDetailTab | undefined;
  initialQuery?: string | undefined;
  initialState?: AIProvidersFilterState | undefined;
  onCountsChanged?: (() => void) | undefined;
};

export function AIProvidersWorkspace({
  api,
  credentials = null,
  routeView = 'overview',
  section = 'connections',
  resourceId,
  initialTab = 'general',
  initialQuery = '',
  initialState = '',
  onCountsChanged,
}: AIProvidersWorkspaceProps) {
  if (!api) {
    return (
      <div className="ai-workspace ai-route-enter">
        <PageHeader
          eyebrow="AI PROVIDERS"
          title="AI Providers"
          description="集中管理 Connections、Models、Profiles、憑證與存取權限。"
        />
        <Notice>尚未設定 Core 服務端點，無法管理 AI Providers 資源。</Notice>
      </div>
    );
  }

  return (
    <RuntimeMonitorProvider api={api}>
      <div className="ai-workspace">
        {routeView === 'overview' && <OverviewView api={api} />}
        {routeView === 'list' && (
          <ResourceListView
            key={section}
            api={api}
            section={section}
            initialQuery={initialQuery}
            initialState={initialState}
            onCountsChanged={onCountsChanged}
          />
        )}
        {routeView === 'new' && (
          <ResourceDetailView
            key={`new:${section}`}
            api={api}
            credentials={credentials}
            section={section}
            resourceId={null}
            initialTab={initialTab === 'advanced' ? 'advanced' : 'general'}
            onCountsChanged={onCountsChanged}
          />
        )}
        {routeView === 'detail' && resourceId !== undefined && (
          <ResourceDetailView
            key={`detail:${section}:${resourceId}`}
            api={api}
            credentials={credentials}
            section={section}
            resourceId={resourceId}
            initialTab={initialTab}
            onCountsChanged={onCountsChanged}
          />
        )}
      </div>
    </RuntimeMonitorProvider>
  );
}
