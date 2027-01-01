import type { UserPreferenceChanges, UserPreferences } from './contract.ts';

/** Coalesces rapid preference edits, submits sequentially with generation CAS,
 * ignores out-of-order responses, and clears all state on account switch (S01/S02). */
export class PreferencesSyncController {
  private sessionKey: string | null = null;
  private generation = 0;
  private pendingChanges: UserPreferenceChanges = {};
  private inFlight = false;
  private failed = false;
  private epoch = 0;
  private readonly saveFn: (generation: number, changes: UserPreferenceChanges) => Promise<UserPreferences>;
  private readonly onSynced: (prefs: UserPreferences) => void;
  private readonly onError: (error: unknown) => void;

  constructor(
    saveFn: (generation: number, changes: UserPreferenceChanges) => Promise<UserPreferences>,
    onSynced: (prefs: UserPreferences) => void,
    onError: (error: unknown) => void,
  ) {
    this.saveFn = saveFn;
    this.onSynced = onSynced;
    this.onError = onError;
  }

  hydrate(sessionKey: string, prefs: UserPreferences): void {
    this.sessionKey = sessionKey;
    this.generation = prefs.generation;
    this.pendingChanges = {};
    this.epoch += 1;
    this.failed = false;
    this.inFlight = false;
  }

  reset(): void {
    this.sessionKey = null;
    this.generation = 0;
    this.pendingChanges = {};
    this.epoch += 1;
    this.failed = false;
    this.inFlight = false;
  }

  enqueue(sessionKey: string, changes: UserPreferenceChanges): void {
    if (this.sessionKey !== sessionKey) return;
    this.pendingChanges = { ...this.pendingChanges, ...changes };
    if (!this.inFlight) {
      void this.flush();
    }
  }

  private async flush(): Promise<void> {
    if (this.failed || this.inFlight || !this.sessionKey) return;
    const keys = Object.keys(this.pendingChanges);
    if (keys.length === 0) return;

    const batch = { ...this.pendingChanges };
    this.pendingChanges = {};
    const activeEpoch = this.epoch;
    const activeGen = this.generation;
    this.inFlight = true;

    try {
      const saved = await this.saveFn(activeGen, batch);
      if (this.epoch !== activeEpoch) return;
      this.generation = saved.generation;
      if(!Object.keys(this.pendingChanges).length)this.onSynced(saved);
    } catch (err) {
      if (this.epoch !== activeEpoch) return;
      this.pendingChanges = { ...batch, ...this.pendingChanges };
      this.failed = true;
      this.onError(err);
    } finally {
      if (this.epoch === activeEpoch) {
        this.inFlight = false;
        if (!this.failed && Object.keys(this.pendingChanges).length > 0) {
          void this.flush();
        }
      }
    }
  }
}
