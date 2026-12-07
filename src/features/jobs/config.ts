import { boolean, integer, object } from '../../core/config/validation.ts';
export function parseJobsConfig(value: unknown) {
  const r = object(value, 'modules.jobs', ['enabled', 'pageSize']);
  return { enabled: boolean(r.enabled, 'modules.jobs.enabled'), pageSize: integer(r.pageSize, 'modules.jobs.pageSize', 1, 100) } as const;
}
