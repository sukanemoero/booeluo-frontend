import { choice, ConfigError, deepFreeze, integer, object, text } from '../core/config/validation.ts';
import { parseLibraryConfig } from '../features/library/index.ts';
import { parseUploadConfig } from '../features/upload/index.ts';
import { parseSearchConfig } from '../features/search/index.ts';
import { parseAnalysisConfig } from '../features/analysis/index.ts';
import { parseJobsConfig } from '../features/jobs/index.ts';
import { parseSystemConfig } from '../features/system/index.ts';
export function parseConfig(value: unknown) {
  const r = object(value, 'root', ['schemaVersion', 'app', 'dataSource', 'modules']);
  integer(r.schemaVersion, 'schemaVersion', 1, 1);
  const a = object(r.app, 'app', ['name', 'locale', 'theme', 'initialRoute']);
  const rawDataSource = r.dataSource && typeof r.dataSource === 'object' && !Array.isArray(r.dataSource) ? r.dataSource as Record<string, unknown> : null;
  const allowedDataSourceKeys = [...(rawDataSource && Object.hasOwn(rawDataSource, 'backendRoles') ? ['backendRoles'] : []), 'mode', ...(rawDataSource && Object.hasOwn(rawDataSource, 'runtimeId') ? ['runtimeId'] : []), ...(rawDataSource && Object.hasOwn(rawDataSource, 'bffAuth') ? ['bffAuth'] : []), ...(rawDataSource && Object.hasOwn(rawDataSource, 'coreConfigured') ? ['coreConfigured'] : [])];
  const d = object(r.dataSource, 'dataSource', allowedDataSourceKeys);
  const runtimeId = d.runtimeId;
  if (runtimeId !== undefined && (typeof runtimeId !== 'string' || !/^[0-9a-f]{32}$/.test(runtimeId) || d.mode !== 'live')) throw new ConfigError('dataSource.runtimeId', 'invalid managed runtime namespace');
  const bffAuth = d.bffAuth;
  if (bffAuth !== undefined && (typeof bffAuth !== 'boolean' || d.mode !== 'live')) throw new ConfigError('dataSource.bffAuth', 'invalid BFF auth flag');
  const roles = d.backendRoles;
  const allowedRoles = ['api', 'coordinator', 'outbox', 'worker-embedding', 'worker-ingestion', 'worker-attributes', 'worker-vision', 'worker-metadata'];
  if (roles !== undefined && (d.mode !== 'live' || !Array.isArray(roles) || roles.length > allowedRoles.length ||
      !roles.every(role => typeof role === 'string' && allowedRoles.includes(role)) ||
      !allowedRoles.slice(0, 3).every(role => roles.includes(role)) || new Set(roles).size !== roles.length)) {
    throw new ConfigError('dataSource.backendRoles', 'invalid deployment roles');
  }
  const coreConfigured = d.coreConfigured;
  if (coreConfigured !== undefined && (typeof coreConfigured !== 'boolean' || d.mode !== 'live')) throw new ConfigError('dataSource.coreConfigured', 'invalid Core flag');
  const m = object(r.modules, 'modules', ['library', 'upload', 'search', 'analysis', 'jobs', 'system']);
  const config = {
    schemaVersion: 1 as const,
    app: { name: text(a.name, 'app.name', 40), locale: choice(a.locale, 'app.locale', ['zh-TW']), theme: choice(a.theme, 'app.theme', ['light', 'dark', 'system']), initialRoute: choice(a.initialRoute, 'app.initialRoute', ['/posts', '/upload', '/search', '/jobs', '/system']) },
    dataSource: {
      mode: choice(d.mode, 'dataSource.mode', ['offline', 'live']),
      ...(typeof runtimeId === 'string' ? { runtimeId } : {}),
      ...(typeof bffAuth === 'boolean' ? { bffAuth } : {}),
      ...(Array.isArray(roles) ? { backendRoles: roles.map(String) } : {}),
      ...(typeof coreConfigured === 'boolean' ? { coreConfigured } : {}),
    },
    modules: { library: parseLibraryConfig(m.library), upload: parseUploadConfig(m.upload), search: parseSearchConfig(m.search), analysis: parseAnalysisConfig(m.analysis), jobs: parseJobsConfig(m.jobs), system: parseSystemConfig(m.system) },
  };
  const enabled = { '/posts': true, '/upload': config.modules.upload.enabled, '/search': config.modules.search.enabled, '/jobs': config.modules.jobs.enabled, '/system': true };
  if (!enabled[config.app.initialRoute])
    throw new ConfigError('app.initialRoute', 'the selected page is disabled');
  return deepFreeze(config);
}
export type RuntimeConfig = ReturnType<typeof parseConfig>;
