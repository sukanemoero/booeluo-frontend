import { reservePort, bindPort } from '../../core/capabilities.ts';
import type { CapabilityDefinition, PortSlot } from '../../core/capabilities.ts';
import type { ReviewAPI } from './contract.ts';
import type { JsonClient } from '../../infrastructure/http/client.ts';
import { createLiveReviewAPI } from './live.ts';
export * from './contract.ts';
export * from './live.ts';
export function createReviewSlot(http?:JsonClient|null): PortSlot<ReviewAPI> { return http ? bindPort(createLiveReviewAPI(http)) : reservePort<ReviewAPI>(); }
export function reviewCapabilities(slot: PortSlot<ReviewAPI>): readonly CapabilityDefinition[] {
  return [{ id: 'review.workspace', label: 'Review / Merge / Split', configured: true, implemented: slot.kind === 'implemented', dependency: 'admin-review', workspace: true }];
}
