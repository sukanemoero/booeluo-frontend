export const staticHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
} as const;
export function safePath(rawUrl: string): string | null {
  try {
    if (!rawUrl.startsWith('/') || rawUrl.length > 8192) return null;
    const rawPath = rawUrl.split('?')[0] ?? '/';
    let decoded = rawPath;
    for (let i = 0; i < 3; i++) { const next = decodeURIComponent(decoded); if (next === decoded) break; decoded = next; }
    if (/[\u0000-\u001f\u007f\\]/.test(decoded) || decoded.split('/').some((part) => part === '..' || part === '.')) return null;
    return decoded;
  } catch { return null; }
}
export function forbiddenPath(urlPath: string): boolean {
  return /(?:^|\/)(?:\.env(?:\.[^/]*)?|\.git|conf|deploy|scripts|docs|tests|\.yarn|\.artifacts|\.vault|secrets|packages|apps|coverage|test-results)(?:\/|$)/i.test(urlPath) || /\.(?:pem|key|crt|yaml|yml|age|identity|sqlite3(?:-journal|-wal|-shm)?)$/i.test(urlPath) || /\.local\.json$/i.test(urlPath) || /^\/(?:package\.json|yarn\.lock|tsconfig[^/]*|vite\.config[^/]*|README[^/]*|Dockerfile|compose\.yaml|Makefile|\.node-version)$/i.test(urlPath);
}
export function isAppPath(urlPath: string): boolean {
  return /^\/(?:posts(?:\/[^/]+\/[^/]+)?|favorites|tags|pools(?:\/[^/]+)?|asset\/[^/]+|history|upload|search|jobs(?:\/asset\/[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}|\/[^/]+)?|graph|atlas|review|ai-providers(?:\/(?:connections|models|profiles|strategies)(?:\/(?:new|[1-9][0-9]{0,18}))?)?|system(?:\/connection)?|settings(?:\/(?:interface|account))?)?\/?$/.test(urlPath);
}
