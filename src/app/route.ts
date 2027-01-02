export type AIProvidersSection = 'connections' | 'models' | 'profiles' | 'strategies';
export type AIProvidersDetailTab = 'general' | 'advanced' | 'status' | 'credentials' | 'permissions' | 'revisions';
export type AIProvidersFilterState = '' | 'draft' | 'active' | 'archived';

const AI_SECTIONS: readonly AIProvidersSection[] = ['connections', 'models', 'profiles', 'strategies'];
const AI_DETAIL_TABS: readonly AIProvidersDetailTab[] = ['general', 'advanced', 'status', 'credentials', 'permissions', 'revisions'];
const AI_STATES: readonly AIProvidersFilterState[] = ['', 'draft', 'active', 'archived'];

export type Route = {
  page: 'posts' | 'favorites';
  tags: string;
} | {
  page: 'post';
  instanceId: string;
  postId: string;
} | {
  page: 'tags' | 'pools' | 'history' | 'upload' | 'search' | 'jobs' | 'system' | 'connection' | 'settings' | 'settings-interface' | 'settings-account' | 'atlas' | 'review' | 'not-found' | 'home';
} | {
  page: 'ai-providers';
  view: 'overview';
} | {
  page: 'ai-providers';
  view: 'list';
  section: AIProvidersSection;
  q: string;
  state: AIProvidersFilterState;
} | {
  page: 'ai-providers';
  view: 'new';
  section: AIProvidersSection;
  tab: 'general' | 'advanced';
  initialContract?: 'analysis' | 'search';
} | {
  page: 'ai-providers';
  view: 'detail';
  section: AIProvidersSection;
  id: number;
  tab: AIProvidersDetailTab;
} | {
  page: 'graph';
  node: string;
} | {
  page: 'pool';
  id: string;
} | {
  page: 'asset';
  id: string;
  revision: number | null;
} | {
  page: 'job';
  jobId: string;
  tab?: 'failures';
} | {
  page: 'processing';
  assetId: string;
  revision: number;
};

function parseAISection(value: string | undefined): AIProvidersSection | null {
  return value && AI_SECTIONS.includes(value as AIProvidersSection) ? (value as AIProvidersSection) : null;
}

export function parseRoute(location: string): Route {
  try {
    const url = new URL(location, 'https://frontend.invalid');
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    if (parts.some((part) => part.length > 200 || /[\u0000-\u001f\u007f]/.test(part)))
      return { page: 'not-found' };
    if (parts.length === 0)
      return { page: 'home' };
    const page = parts[0];
    if (page === 'ai-providers') {
      if (parts.length === 1) {
        return { page: 'ai-providers', view: 'overview' };
      }
      const section = parseAISection(parts[1]);
      if (!section) return { page: 'not-found' };
      if (parts.length === 2) {
        const rawQ = url.searchParams.get('q') ?? '';
        const q = rawQ.slice(0, 120);
        const rawState = url.searchParams.get('state') ?? '';
        const state: AIProvidersFilterState = AI_STATES.includes(rawState as AIProvidersFilterState)
          ? (rawState as AIProvidersFilterState)
          : '';
        return { page: 'ai-providers', view: 'list', section, q, state };
      }
      if (parts.length === 3) {
        if (parts[2] === 'new') {
          const rawTab = url.searchParams.get('tab');
          const tab: 'general' | 'advanced' = rawTab === 'advanced' ? 'advanced' : 'general';
          const rawContract = section === 'profiles' ? url.searchParams.get('contract') : null;
          const initialContract: 'analysis' | 'search' | undefined =
            rawContract === 'search' || rawContract === 'analysis' ? rawContract : undefined;
          return { page: 'ai-providers', view: 'new', section, tab, ...(initialContract ? { initialContract } : {}) };
        }
        if (/^[1-9][0-9]{0,15}$/.test(parts[2] ?? '') && Number.isSafeInteger(Number(parts[2]))) {
          const rawTab = url.searchParams.get('tab') ?? 'general';
          let tab: AIProvidersDetailTab = AI_DETAIL_TABS.includes(rawTab as AIProvidersDetailTab)
            ? (rawTab as AIProvidersDetailTab)
            : 'general';
          if (tab === 'credentials' && section !== 'connections') tab = 'general';
          if (tab === 'status' && section === 'strategies') tab = 'general';
          return { page: 'ai-providers', view: 'detail', section, id: Number(parts[2]), tab };
        }
      }
      return { page: 'not-found' };
    }
    if (parts.length === 1) {
      if (page === 'posts' || page === 'favorites')
        return { page, tags: (url.searchParams.get('tags') ?? '').slice(0, 1024) };
      if(page==='graph') return {page:'graph',node:(url.searchParams.get('node')??'').slice(0,36)};
      if (page === 'atlas' || page === 'review' || page === 'tags' || page === 'pools' || page === 'history' || page === 'upload' || page === 'search' || page === 'jobs' || page === 'system' || page === 'settings')
        return { page };
    }
    if (page === 'system' && parts.length === 2 && parts[1] === 'connection') return { page: 'connection' };
    if (page === 'settings' && parts.length === 2 && parts[1] === 'interface') return { page: 'settings-interface' };
    if (page === 'settings' && parts.length === 2 && parts[1] === 'account') return { page: 'settings-account' };
    if (page === 'posts' && parts.length === 3 && parts[1] && parts[2])
      return { page: 'post', instanceId: parts[1], postId: parts[2] };
    if (page === 'pools' && parts.length === 2 && parts[1] && /^[1-9][0-9]{0,15}$/.test(parts[1]) && Number.isSafeInteger(Number(parts[1]))) return {page:'pool',id:parts[1]};
    if (page === 'asset' && parts.length === 2 && parts[1] && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(parts[1])) {
      const r=url.searchParams.get('revision');const n=Number(r);
      if(r!==null&&(!/^[1-9][0-9]*$/.test(r)||!Number.isSafeInteger(n)))return {page:'not-found'};
      return {page:'asset',id:parts[1],revision:r===null?null:n};
    }
    if (page === 'jobs' && parts.length === 3 && parts[1]==='asset' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(parts[2]??'')) {
      const r=url.searchParams.get('revision'),n=Number(r);
      if(r===null||! /^[1-9][0-9]*$/.test(r)||!Number.isSafeInteger(n)||n>2147483647)return {page:'not-found'};
      return {page:'processing',assetId:parts[2]!.toLowerCase(),revision:n};
    }
    if (page === 'jobs' && parts.length === 2 && parts[1])
      return { page: 'job', jobId: parts[1], ...(url.searchParams.get('tab')==='failures'?{tab:'failures' as const}:{}) };
    return { page: 'not-found' };
  }
  catch {
    return { page: 'not-found' };
  }
}

/** The shell is stable. Filter/query-only updates do not restart navigation
 * motion; revision changes do represent a different image workspace. */
export function routePresentation(location:string):{identity:string;variant:'relay'|'monogram'}{
  const route=parseRoute(location);
  const compact=route.page==='post'||route.page==='asset'||route.page==='pool'||route.page==='job'||route.page==='processing'||route.page==='connection'||route.page==='settings'||route.page==='settings-interface'||route.page==='settings-account'||route.page==='not-found'||(route.page==='ai-providers'&&(route.view==='new'||route.view==='detail'));
  const identity=route.page==='ai-providers'?'/ai-providers':location.split(/[?#]/,1)[0]??location;
  return {identity:route.page==='asset'||route.page==='processing'?identity+':'+(route.revision??'current'):identity,variant:compact?'monogram':'relay'};
}
