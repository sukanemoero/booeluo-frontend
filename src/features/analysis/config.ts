import { boolean, object } from '../../core/config/validation.ts';
export function parseAnalysisConfig(value: unknown) {
  const r = object(value, 'modules.analysis', ['enabled']);
  return { enabled: boolean(r.enabled, 'modules.analysis.enabled') } as const;
}
