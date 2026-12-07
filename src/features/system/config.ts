import { integer, object } from '../../core/config/validation.ts';
/** Status is essential and cannot be hidden by disabling a feature. */
export function parseSystemConfig(value: unknown) {
  const r = object(value, 'modules.system', ['checkTimeoutMs']);
  return { checkTimeoutMs: integer(r.checkTimeoutMs, 'modules.system.checkTimeoutMs', 100, 15000) } as const;
}
