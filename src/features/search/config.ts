import { boolean, integer, object } from '../../core/config/validation.ts';
export function parseSearchConfig(value: unknown) {
  const r = object(value, 'modules.search', ['enabled', 'pageSize']);
  return { enabled: boolean(r.enabled, 'modules.search.enabled'), pageSize: integer(r.pageSize, 'modules.search.pageSize', 1, 100) } as const;
}
