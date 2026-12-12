import { reservePort, bindPort } from '../../core/capabilities.ts';
import type { CapabilityDefinition, PortSlot } from '../../core/capabilities.ts';
import type { GraphAPI } from './contract.ts';
import type { JsonClient } from '../../infrastructure/http/client.ts';
import { createLiveGraphAPI } from './live.ts';
export * from './contract.ts';
export * from './live.ts';
export function createGraphSlot(http?:JsonClient|null): PortSlot<GraphAPI> { return http ? bindPort(createLiveGraphAPI(http)) : reservePort<GraphAPI>(); }
export function graphCapabilities(slot: PortSlot<GraphAPI>): readonly CapabilityDefinition[] {
  return [{ id: 'graph.workspace', label: 'Knowledge Graph', configured: true, implemented: slot.kind === 'implemented', dependency: 'processing', workspace: true }];
}
