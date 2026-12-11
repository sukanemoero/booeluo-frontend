import type { CapabilityDefinition, PortSlot } from '../../core/capabilities.ts';
import { reservePort } from '../../core/capabilities.ts';
import type { SemanticSearchPort, HybridSearchPort, RerankPort } from './extensions.ts';
export function createSearchExtensions() {
  return { semantic: reservePort<SemanticSearchPort>(), hybrid: reservePort<HybridSearchPort>(), rerank: reservePort<RerankPort>() };
}
export function searchCapabilities(enabled: boolean, ports: { semantic: PortSlot<SemanticSearchPort>; hybrid: PortSlot<HybridSearchPort>; rerank: PortSlot<RerankPort> }, live = false): readonly CapabilityDefinition[] {
  const implemented = live || ports.semantic.kind === 'implemented';
  return [
    { id: 'search.workspace', label: '語意搜尋', configured: enabled, implemented, dependency: 'processing', workspace: true },
    { id: 'search.text', label: '自然語言搜尋', configured: enabled, implemented, dependency: 'processing' },
    { id: 'search.image', label: '以圖搜圖', configured: enabled, implemented, dependency: 'processing' },
    { id: 'search.hybrid', label: 'Hybrid Search', configured: enabled, implemented: live || ports.hybrid.kind === 'implemented', dependency: 'processing' },
    { id:'search.adaptive',label:'Adaptive Search',configured:enabled,implemented:live,dependency:'processing' },
    // Region vectors require separately verified catalog support; do not infer from text/image.
    { id: 'search.region', label: 'Region Search', configured: enabled, implemented: live, dependency: 'processing' },
    { id: 'search.rerank', label: 'Reranker', configured: enabled, implemented: live || ports.rerank.kind === 'implemented', dependency: 'processing' },
  ];
}
