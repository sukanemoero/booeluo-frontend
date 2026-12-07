import { reservePort } from '../../core/capabilities.ts';
import type { CapabilityDefinition, PortSlot } from '../../core/capabilities.ts';
import type { AnalysisAPI } from './contract.ts';
import type { RegionReadPort, ComparisonReadPort } from './extensions.ts';
export function createAnalysisExtensions() {
  return { snapshot: reservePort<AnalysisAPI>(), regions: reservePort<RegionReadPort>(), comparisons: reservePort<ComparisonReadPort>() };
}
export function analysisCapabilities(enabled: boolean, ports: { snapshot: PortSlot<AnalysisAPI>; regions: PortSlot<RegionReadPort>; comparisons: PortSlot<ComparisonReadPort> }): readonly CapabilityDefinition[] {
  return [
    { id: 'analysis.snapshot', label: 'AI 分析', configured: enabled, implemented: ports.snapshot.kind === 'implemented', dependency: 'processing', workspace: true },
    { id: 'analysis.regions', label: 'Region Analysis', configured: enabled, implemented: ports.regions.kind === 'implemented', dependency: 'processing' },
    { id: 'analysis.comparisons', label: 'Comparison', configured: enabled, implemented: ports.comparisons.kind === 'implemented', dependency: 'processing' },
  ];
}
