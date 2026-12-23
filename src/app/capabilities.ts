import type { JsonClient } from '../infrastructure/http/client.ts';
import { CapabilityCatalog } from '../core/capabilities.ts';
import type { CapabilityContext, CapabilityEvidence } from '../core/capabilities.ts';
import { libraryCapabilities } from '../features/library/index.ts';
import { uploadCapabilities } from '../features/upload/index.ts';
import { jobsCapabilities } from '../features/jobs/index.ts';
import { createSearchExtensions, searchCapabilities } from '../features/search/index.ts';
import { createAnalysisExtensions, analysisCapabilities } from '../features/analysis/index.ts';
import { createGraphSlot, graphCapabilities } from '../features/graph/index.ts';
import { createAtlasSlot, atlasCapabilities } from '../features/atlas/index.ts';
import { reviewCapabilities, createReviewSlot } from '../features/review/index.ts';
import { coreRegistryCapabilities } from '../features/core-registry/index.ts';
import type { StatusSnapshot } from '../features/system/index.ts';
import type { RuntimeConfig } from './config.ts';
/** Composition owns the slots, not their implementation or UI. */
export function createDeferredPorts(http?:JsonClient|null) {
  return Object.freeze({
    search: createSearchExtensions(), analysis: createAnalysisExtensions(),
    graph: createGraphSlot(http), atlas: createAtlasSlot(http), review: createReviewSlot(http),
  });
}
export type DeferredPorts = ReturnType<typeof createDeferredPorts>;
export function createCapabilityCatalog(config: RuntimeConfig, ports: DeferredPorts): CapabilityCatalog {
  return new CapabilityCatalog([
    ...libraryCapabilities(),
    ...uploadCapabilities(config.modules.upload.enabled, config.modules.analysis.enabled, config.dataSource.mode === 'live'),
    ...jobsCapabilities(config.modules.jobs.enabled),
    ...searchCapabilities(config.modules.search.enabled, ports.search, config.dataSource.mode === 'live'),
    ...analysisCapabilities(config.modules.analysis.enabled, ports.analysis, config.dataSource.mode === 'live'),
    ...graphCapabilities(ports.graph),
    ...atlasCapabilities(ports.atlas),
    ...reviewCapabilities(ports.review),
    ...coreRegistryCapabilities(config.dataSource.mode === 'live' && config.dataSource.coreConfigured === true),
    { id: 'system.workspace', label: '系統狀態', configured: true, implemented: true },
    { id: 'system.ai-management.workspace', label: 'AI Configuration', configured: true, implemented: true },
    { id: 'system.ai-management.write', label: 'AI 管理寫入', configured: true, implemented: true, dependency: 'managed-ai-write' },
    { id: 'settings.workspace', label: '介面設定', configured: true, implemented: true },
  ]);
}
export function capabilityContext(mode: RuntimeConfig['dataSource']['mode'], health: StatusSnapshot): CapabilityContext {
  const evidence: Record<string, CapabilityEvidence> = {};
  for (const service of health.services) {
    evidence[service.id] = service.state === 'online' ? { state: 'ready', reason: 'service_observed' }
      : { state: 'unavailable', reason: service.state === 'offline' ? 'dependency_offline' : service.state === 'degraded' ? 'dependency_degraded' : 'dependency_not_observed' };
  }
  const plans = health.uploadPlans;
  evidence['upload-ai-plan'] = !plans ? { state: 'unavailable', reason: 'dependency_not_observed' }
    : !plans.enabled ? { state: 'disabled', reason: 'backend_disabled' }
      : plans.plans.some((p) => p.ai && p.available) ? { state: 'ready', reason: 'service_observed' }
        : { state: 'blocked', reason: 'prerequisite_missing' };
  // No admin access is inferred from worker health or an optional administrator token.
  return { mode, evidence };
}
