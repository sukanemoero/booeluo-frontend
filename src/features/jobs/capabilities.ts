import type { CapabilityDefinition } from '../../core/capabilities.ts';
export function jobsCapabilities(enabled: boolean): readonly CapabilityDefinition[] {
  return [{ id: 'jobs.workspace', label: '處理工作', configured: enabled, implemented: true, dependency: 'processing', workspace: true }];
}
