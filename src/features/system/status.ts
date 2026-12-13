import type { UploadPlanCatalog } from '../../core/upload-plans.ts';
import type { MessagingObservation } from './messaging-model.ts';
import type { ConnectionState, Unsubscribe } from '../../core/contracts.ts';
import { AppError, safeError } from '../../core/errors.ts';
import { HealthProbeError, type ServiceHealth, type SystemAPI, type ProbeObservation } from './contract.ts';
export type StatusSnapshot = Readonly<{
  state: ConnectionState;
  checking: boolean;
  checkedAt: string | null;
  reason: string;
  probes?: readonly ProbeObservation[];
  history?: readonly HealthHistoryEntry[];
  services: readonly ServiceHealth[];
  /** Legacy summary for the system status badge only. */
  aiPlanAvailable?: boolean | null;
  uploadPlans?: UploadPlanCatalog | null;
  messaging?: MessagingObservation | null;
}>;
export const healthHistoryLimit = 40;
export type HealthHistoryEntry = Readonly<{
  observedAt: string;
  state: ConnectionState;
  services: readonly Pick<ServiceHealth,'id'|'state'>[];
  probes: readonly ProbeObservation[];
}>;
/** Keep only bounded, non-secret observations in app-scope memory. */
export function appendHealthHistory(previous: readonly HealthHistoryEntry[], entry: HealthHistoryEntry): readonly HealthHistoryEntry[] {
  return [...previous,entry].slice(-healthHistoryLimit);
}
const unknownServices: readonly ServiceHealth[] = ['processing', 'booru', 'scanner', 'workers', 'ai'].map((id) => ({ id: id as ServiceHealth['id'], state: 'unknown' as const, reason: 'not_observed' }));
export class StatusController {
  private value: StatusSnapshot;
  private listeners = new Set<() => void>();
  private generation = 0;
  private controller: AbortController | null = null;
  private disposed = false;
  private readonly api: SystemAPI;
  private readonly timeoutMs: number;
  private readonly mode: 'offline' | 'live';
  constructor(api: SystemAPI, timeoutMs: number, mode: 'offline' | 'live' = 'offline') {
    this.api = api; this.timeoutMs = timeoutMs; this.mode = mode;
    this.value = Object.freeze({ state: mode === 'offline' ? 'offline' : 'unknown', checking: false, checkedAt: null, reason: mode === 'offline' ? 'adapter_not_installed' : 'not_observed', services: unknownServices, aiPlanAvailable: null, uploadPlans: null });
  }
  getSnapshot = (): StatusSnapshot => this.value;
  subscribe = (listener: () => void): Unsubscribe => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private publish(value: StatusSnapshot) { this.value = Object.freeze(value); for (const listener of this.listeners) listener(); }
  async check(): Promise<void> {
    if (this.disposed) return;
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    const generation = ++this.generation;
    this.publish({ ...this.value, checking: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;
    try {
      const aborted = new Promise<never>((_resolve, reject) => {
        onAbort = () => reject(new AppError('canceled', 'Status check canceled.'));
        controller.signal.addEventListener('abort', onAbort, { once: true });
      });
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => { reject(new AppError('timeout', 'Status check timed out.')); controller.abort(); }, this.timeoutMs);
      });
      const result = await Promise.race([this.api.readHealth({ signal: controller.signal }), timeout, aborted]);
      if (generation !== this.generation || this.disposed) return;
      const history = this.mode === 'live' ? appendHealthHistory(this.value.history??[],{observedAt:result.observedAt,state:result.state,services:result.services.map(({id,state})=>({id,state})),probes:result.probes??[]}) : undefined;
      this.publish({ state: result.state, checking: false, checkedAt: result.observedAt, reason: 'observed', services: result.services, ...(history?{history,probes:result.probes??[]}:{}), aiPlanAvailable: result.aiPlanAvailable ?? null, uploadPlans: result.uploadPlans ?? null, messaging: result.messaging ?? null });
    } catch (error) {
      if (generation !== this.generation || this.disposed) return;
      const f = safeError(error);
      const unknown = ['unauthenticated', 'forbidden', 'not_found', 'validation', 'rate_limited'].includes(f.code);
      const state = unknown ? 'unknown' as const : 'offline' as const;
      const checkedAt = new Date().toISOString();
      const probes=error instanceof HealthProbeError?error.probes:[];
      const history = this.mode==='live' ? appendHealthHistory(this.value.history??[],{observedAt:checkedAt,state,services:unknownServices.map(({id,state})=>({id,state})),probes}) : undefined;
      this.publish({ state, checking: false, checkedAt, ...(history?{history,probes}:{}), reason: f.code === 'offline' && this.mode === 'offline' ? 'adapter_not_installed' : f.code, services: unknownServices, aiPlanAvailable: null, uploadPlans: null });
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      if (onAbort) controller.signal.removeEventListener('abort', onAbort);
      if (this.controller === controller) this.controller = null;
    }
  }
  cancelCheck(): void {
    if (!this.controller || this.disposed) return;
    ++this.generation;
    this.controller.abort();
    this.controller = null;
    this.publish({ ...this.value, checking: false });
  }
  dispose(): void { this.disposed = true; ++this.generation; this.controller?.abort(); this.listeners.clear(); }
}
