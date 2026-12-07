import { reservePort } from '../../core/capabilities.ts';
import type { CapabilityDefinition, PortSlot } from '../../core/capabilities.ts';
import type { GraphAPI } from './contract.ts';
export * from './contract.ts';
export function createGraphSlot(): PortSlot<GraphAPI> { return reservePort<GraphAPI>(); }
export function graphCapabilities(slot: PortSlot<GraphAPI>): readonly CapabilityDefinition[] {
  return [{ id: 'graph.workspace', label: 'Knowledge Graph', configured: true, implemented: slot.kind === 'implemented', dependency: 'processing', workspace: true }];
}
