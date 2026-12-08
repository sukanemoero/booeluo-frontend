import { reservePort } from '../../core/capabilities.ts';
import type { CapabilityDefinition, PortSlot } from '../../core/capabilities.ts';
import type { ReviewAPI } from './contract.ts';
export * from './contract.ts';
export function createReviewSlot(): PortSlot<ReviewAPI> { return reservePort<ReviewAPI>(); }
export function reviewCapabilities(slot: PortSlot<ReviewAPI>): readonly CapabilityDefinition[] {
  return [{ id: 'review.workspace', label: 'Review / Merge / Split', configured: true, implemented: slot.kind === 'implemented', dependency: 'admin-review', workspace: true }];
}
