import type { ConnectionState, Unsubscribe } from '../../core/contracts.ts';
import { AppError, safeError } from '../../core/errors.ts';
import type { ServiceHealth, SystemAPI } from './contract.ts';
export type StatusSnapshot = Readonly<{
  state: ConnectionState;
  checking: boolean;
  checkedAt: string | null;
  reason: string;
  services: readonly ServiceHealth[];
}>;
const unknownServices: readonly ServiceHealth[] = ['processing', 'booru', 'scanner', 'workers', 'ai'].map((id) => ({ id: id as ServiceHealth['id'], state: 'unknown' as const, reason: 'not_observed' }));
export class StatusController {
  private value: StatusSnapshot = Object.freeze({ state: 'offline', checking: false, checkedAt: null, reason: 'adapter_not_installed', services: unknownServices });
  private listeners = new Set<() => void>();
  private generation = 0;
  private controller: AbortController | null = null;
  private disposed = false;
  private readonly api: SystemAPI;
  private readonly timeoutMs: number;
  constructor(api: SystemAPI, timeoutMs: number) { this.api = api; this.timeoutMs = timeoutMs; }
  getSnapshot = (): StatusSnapshot => this.value;
  subscribe = (listener: () => void): Unsubscribe => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private publish(value: StatusSnapshot) {
    this.value = Object.freeze(value); for (const listener of this.listeners)
      listener();
  }
  async check(): Promise<void> {
    if (this.disposed)
      return;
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
        timer = setTimeout(() => {
          // Settle timeout before abort so the observed reason stays timeout.
          reject(new AppError('timeout', 'Status check timed out.'));
          controller.abort();
        }, this.timeoutMs);
      });
      const result = await Promise.race([this.api.readHealth({ signal: controller.signal }), timeout, aborted]);
      if (generation !== this.generation || this.disposed)
        return;
      this.publish({ state: result.state, checking: false, checkedAt: new Date().toISOString(), reason: 'observed', services: result.services });
    }
    catch (error) {
      if (generation !== this.generation || this.disposed)
        return;
      const failure = safeError(error);
      this.publish({ state: 'offline', checking: false, checkedAt: new Date().toISOString(), reason: failure.code === 'offline' ? 'adapter_not_installed' : failure.code, services: unknownServices });
    }
    finally {
      if (timer !== undefined)
        clearTimeout(timer);
      if (onAbort)
        controller.signal.removeEventListener('abort', onAbort);
      if (this.controller === controller)
        this.controller = null;
    }
  }
  dispose(): void { this.disposed = true; ++this.generation; this.controller?.abort(); this.listeners.clear(); }
}
