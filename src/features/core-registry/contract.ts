import type { CapabilityDefinition } from '../../core/capabilities.ts';
import type { RequestContext } from '../../core/contracts.ts';

export type CoreResourceKind = 'provider' | 'model' | 'profile' | 'strategy';
export type CoreResourceState = 'draft' | 'active' | 'archived';
export type CoreCapabilities = Readonly<{
  version: '1';
  authenticationConfigured: boolean;
  resourceRegistry: boolean;
  registrySnapshots: boolean;
  serviceDelegation: boolean;
  ingestion: boolean;
}>;
export type CoreResource = Readonly<{
  id: number;
  kind: CoreResourceKind;
  name: string;
  state: CoreResourceState;
  generation: number;
  activeRevisionId: number | null;
  createdAt: string | null;
  updatedAt: string | null;
}>;
export type CoreRevisionSummary = Readonly<{
  id: number;
  resourceId: number;
  state: string;
  createdAt: string | null;
}>;
export type CoreResolution = Readonly<{
  resourceId: number;
  revisionId: number;
  kind: CoreResourceKind;
}>;
export interface CoreRegistryAPI {
  getCapabilities(context?: RequestContext): Promise<CoreCapabilities>;
  getReadiness(context?: RequestContext): Promise<{ ready: boolean }>;
  listResources(query?: { kind?: CoreResourceKind; state?: CoreResourceState; q?: string; after?: string }, context?: RequestContext): Promise<{ items: readonly CoreResource[]; next: string | null }>;
  getResource(id: number, context?: RequestContext): Promise<CoreResource>;
  listRevisions(id: number, query?: { after?: string }, context?: RequestContext): Promise<{ items: readonly CoreRevisionSummary[]; next: string | null }>;
  resolveActive(id: number, context?: RequestContext): Promise<CoreResolution>;
}

/** Explicit Core capabilities matching pinned Core OpenAPI 1.1.0.
 * Bearer-authenticated writes, Core native Library/Favorites JSON APIs, and
 * account profile endpoints remain explicitly disabled until Core publishes them. */
export function coreRegistryCapabilities(configured: boolean): readonly CapabilityDefinition[] {
  return [
    { id: 'core.registry.read', label: 'Core Resource Registry 讀取', configured, implemented: configured, dependency: 'core' },
    { id: 'core.registry.write', label: 'Core Resource Registry 寫入（待 Core Bearer 契約）', configured: false, implemented: false, dependency: 'core' },
    { id: 'core.library.native', label: 'Core 圖庫直連 API（待 Core Bearer 契約）', configured: false, implemented: false, dependency: 'core' },
    { id: 'core.favorites.native', label: '個人收藏同步（待 Core 契約）', configured: false, implemented: false, dependency: 'core' },
  ];
}
