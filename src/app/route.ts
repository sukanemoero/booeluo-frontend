export type Route = {
  page: 'posts' | 'favorites';
  tags: string;
} | {
  page: 'post';
  instanceId: string;
  postId: string;
} | {
  page: 'tags' | 'pools' | 'history' | 'upload' | 'search' | 'jobs' | 'system' | 'settings' | 'not-found' | 'home';
} | {
  page: 'job';
  jobId: string;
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
        return { page, tags: (url.searchParams.get('tags') ?? '').slice(0, 500) };
      if (page === 'tags' || page === 'pools' || page === 'history' || page === 'upload' || page === 'search' || page === 'jobs' || page === 'system' || page === 'settings')
        return { page };
    }
    if (page === 'posts' && parts.length === 3 && parts[1] && parts[2])
      return { page: 'post', instanceId: parts[1], postId: parts[2] };
    if (page === 'jobs' && parts.length === 2 && parts[1])
      return { page: 'job', jobId: parts[1] };
    return { page: 'not-found' };
  }
  catch {
    return { page: 'not-found' };
  }
}
