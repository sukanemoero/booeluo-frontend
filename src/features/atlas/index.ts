import { reservePort } from '../../core/capabilities.ts';
import type { CapabilityDefinition, PortSlot } from '../../core/capabilities.ts';
import type { AtlasAPI } from './contract.ts';
export * from './contract.ts';
export function createAtlasSlot(): PortSlot<AtlasAPI> { return reservePort<AtlasAPI>(); }
export function atlasCapabilities(slot: PortSlot<AtlasAPI>): readonly CapabilityDefinition[] {
  return [{ id: 'atlas.workspace', label: 'Atlas', configured: true, implemented: slot.kind === 'implemented', dependency: 'processing', workspace: true }];
}
