export type Route = {
  page: 'posts' | 'favorites';
  tags: string;
} | {
  page: 'post';
  instanceId: string;
  postId: string;
} | {
  page: 'tags' | 'pools' | 'history' | 'upload' | 'search' | 'jobs' | 'ai-providers' | 'system' | 'connection' | 'settings' | 'atlas' | 'review' | 'not-found' | 'home';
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
export function parseRoute(location: string): Route {
  try {
    const url = new URL(location, 'https://frontend.invalid');
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    if (parts.some((part) => part.length > 200 || /[\u0000-\u001f\u007f]/.test(part)))
      return { page: 'not-found' };
    if (parts.length === 0)
      return { page: 'home' };
    const page = parts[0];
    if (parts.length === 1) {
      if (page === 'posts' || page === 'favorites')
        return { page, tags: (url.searchParams.get('tags') ?? '').slice(0, 1024) };
      if(page==='graph') return {page:'graph',node:(url.searchParams.get('node')??'').slice(0,36)};
      if (page === 'atlas' || page === 'review' || page === 'tags' || page === 'pools' || page === 'history' || page === 'upload' || page === 'search' || page === 'jobs' || page === 'ai-providers' || page === 'system' || page === 'settings')
        return { page };
    }
    if (page === 'system' && parts.length === 2 && parts[1] === 'connection') return { page: 'connection' };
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
  const compact=route.page==='post'||route.page==='asset'||route.page==='pool'||route.page==='job'||route.page==='processing'||route.page==='connection'||route.page==='settings'||route.page==='not-found';
  const identity=location.split(/[?#]/,1)[0]??location;
  return {identity:route.page==='asset'||route.page==='processing'?identity+':'+(route.revision??'current'):identity,variant:compact?'monogram':'relay'};
}
