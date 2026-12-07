import type { Capability, CapabilityState } from './contracts.ts';
export type CapabilityDefinition = Readonly<{
  id: string;
  label: string;
  configured: boolean;
  implemented: boolean;
  dependency?: string;
  /** A workspace may remain navigable to show errors while a dependency is offline. */
  workspace?: boolean;
}>;
export type CapabilityEvidence = Readonly<{
  state: CapabilityState;
  reason: 'service_observed' | 'dependency_offline' | 'dependency_degraded' | 'dependency_not_observed' | 'backend_unsupported' | 'permission_denied' | 'prerequisite_missing' | 'backend_disabled';
}>;
export type CapabilityReason = CapabilityEvidence['reason'] | 'config_disabled' | 'not_implemented' | 'offline_mode' | 'local_ready';
export type CapabilityDecision = Readonly<Capability & {
  id: string;
  label: string;
  reason: CapabilityReason;
  configured: boolean;
  implemented: boolean;
  dependency: string | null;
  evidence: CapabilityEvidence | null;
  canEnter: boolean;
  canInvoke: boolean;
}>;
export type CapabilitySnapshot = Readonly<Record<string, CapabilityDecision>>;
export type CapabilityContext = Readonly<{ mode: 'offline' | 'live'; evidence: Readonly<Record<string, CapabilityEvidence>> }>;
/** Port existence is explicit. A reservation cannot be called or mistaken for a real adapter. */
export type PortSlot<T> = Readonly<{ kind: 'reserved' }> | Readonly<{ kind: 'implemented'; port: T }>;
export function reservePort<T>(): PortSlot<T> { return Object.freeze({ kind: 'reserved' }); }
export function bindPort<T>(port: T): PortSlot<T> { return Object.freeze({ kind: 'implemented', port }); }

export function resolveCapability(def: CapabilityDefinition, context: CapabilityContext): CapabilityDecision {
  const evidence = def.dependency ? context.evidence[def.dependency] ?? null : null;
  let state: CapabilityState;
  let reason: CapabilityReason;
  if (!def.configured) { state = 'disabled'; reason = 'config_disabled'; }
  else if (!def.implemented) { state = 'unsupported'; reason = 'not_implemented'; }
  else if (!def.dependency) { state = 'ready'; reason = 'local_ready'; }
  else if (context.mode === 'offline') { state = 'unavailable'; reason = 'offline_mode'; }
  else if (!evidence) { state = 'unavailable'; reason = 'dependency_not_observed'; }
  else { state = evidence.state; reason = evidence.reason; }
  // "ready" permits an attempt, not authorization or a guarantee of success.
  const canInvoke = state === 'ready';
  const canEnter = canInvoke || (def.workspace === true && state === 'unavailable' && def.configured && def.implemented);
  return Object.freeze({ id: def.id, label: def.label, state, reason, configured: def.configured, implemented: def.implemented,
    dependency: def.dependency ?? null, evidence: evidence ? Object.freeze({ ...evidence }) : null, canEnter, canInvoke });
}
/** Immutable, app-scoped definition registry. It owns no network or UI state. */
export class CapabilityCatalog {
  private readonly definitions: readonly CapabilityDefinition[];
  constructor(definitions: readonly CapabilityDefinition[]) {
    const ids = new Set<string>();
    for (const definition of definitions) {
      if (!/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/.test(definition.id) || ids.has(definition.id))
        throw new Error('Invalid or duplicate capability definition.');
      ids.add(definition.id);
    }
    this.definitions = Object.freeze(definitions.map((definition) => Object.freeze({ ...definition })));
  }
  resolve(context: CapabilityContext): CapabilitySnapshot {
    return Object.freeze(Object.fromEntries(this.definitions.map((definition) => [definition.id, resolveCapability(definition, context)])));
  }
}
export function getCapability(snapshot: CapabilitySnapshot, id: string): CapabilityDecision {
  const value = Object.hasOwn(snapshot, id) ? snapshot[id] : undefined;
  if (!value) throw new Error('Unknown capability identifier.');
  return value;
}
