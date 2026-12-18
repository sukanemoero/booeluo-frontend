import { reservePort, bindPort } from '../../core/capabilities.ts';
import type { CapabilityDefinition, PortSlot } from '../../core/capabilities.ts';
import type { AtlasAPI } from './contract.ts';
import type { JsonClient } from '../../infrastructure/http/client.ts';
import { createLiveAtlasAPI } from './live.ts';
export * from './contract.ts';
export * from './live.ts';
export function createAtlasSlot(http?:JsonClient|null): PortSlot<AtlasAPI> { return http ? bindPort(createLiveAtlasAPI(http)) : reservePort<AtlasAPI>(); }
export function atlasCapabilities(slot: PortSlot<AtlasAPI>): readonly CapabilityDefinition[] {
  return [{ id: 'atlas.workspace', label: 'Atlas', configured: true, implemented: slot.kind === 'implemented', dependency: 'processing', workspace: true }];
}
