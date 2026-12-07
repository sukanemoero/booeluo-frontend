import type { Plugin, ViteDevServer } from 'vite';
import { createLocalGateway } from './gateway.ts';
import { ROOT } from './launch.ts';
import type { RuntimeConfig } from '../src/app/config.ts';
import { forbiddenPath, safePath, staticHeaders } from './http-policy.ts';
/** Private launch files are never served; only the validated public snapshot is exposed. */
export function runtimeConfigPlugin(config: RuntimeConfig, port: number): Plugin {
  const gateway = config.dataSource.mode === 'live' ? createLocalGateway(port, ROOT) : null;
  return {
    name: 'booeluo-public-runtime-config',
    configResolved(resolved) {
      if (resolved.command === 'serve' && resolved.server.host !== '127.0.0.1')
        throw new Error('The development server must bind to loopback.');
    },
    configureServer(server: ViteDevServer) {
      server.middlewares.use((request, response, next) => {
        if (gateway?.(request, response)) return;
        const pathname = safePath(request.url ?? '/');
        if (!pathname || forbiddenPath(pathname)) {
          response.statusCode = 404;
          response.end('Not found');
          return;
        }
        if (pathname === '/runtime-config.json' || pathname === '/healthz') {
          if (request.method !== 'GET' && request.method !== 'HEAD') {
            response.statusCode = 405;
            response.setHeader('Allow', 'GET, HEAD');
            response.end();
            return;
          }
          response.setHeader('Content-Type', 'application/json; charset=utf-8');
          response.setHeader('Cache-Control', 'no-store');
          response.setHeader('X-Content-Type-Options', 'nosniff');
          response.end(request.method === 'HEAD' ? undefined : JSON.stringify(pathname === '/runtime-config.json' ? config : { status: 'ok', scope: 'frontend-http-only' }));
          return;
        }
        if (/^\/(?:v1|api|media|assets)(?:\/|$)/.test(pathname)) {
          response.statusCode = 404;
          response.end('No backend adapter installed');
          return;
        }
        for (const [key, value] of Object.entries(staticHeaders))
          if (key !== 'Content-Security-Policy')
            response.setHeader(key, value);
        next();
      });
    },
  };
}
