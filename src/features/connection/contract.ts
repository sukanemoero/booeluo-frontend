export type ProfileSummary = Readonly<{ id: string; name: string; url: string; clientConfigured: boolean; adminConfigured: boolean }>;
export type ProbeState = 'accepted' | 'denied' | 'unavailable' | 'invalid_response' | 'not_configured';
export type KeyProvider = 'passphrase' | 'secret-service' | 'secret-file';
export type ConnectionSnapshot = Readonly<{
  keyProvider: KeyProvider;
  state: 'locked' | 'unlocked' | 'uninitialized';
  revision: number | null;
  activeId: string | null;
  runningId: string | null;
  applyRequired: boolean;
  activeWrites: number;
  uncertainWrites: boolean;
  legacyAvailable: boolean;
  recoveryRequired: boolean;
  profiles: readonly ProfileSummary[];
  probe?: Readonly<{ id: string; health: ProbeState; client: ProbeState; admin: ProbeState }>;
}>;
type Action =
  | { action: 'initialize' | 'lock' }
  | { action: 'save'; id: string | null; name: string; url: string; clientToken: string | null; adminToken: string | null; removeAdmin: boolean }
  | { action: 'apply'; id: string | null; reconciled: boolean }
  | { action: 'test' | 'remove'; id: string }
  | { action: 'importLegacy'; name: string };
export type ConnectionAction = Action & { expectedRevision: number | null };
export interface ConnectionAPI {
  read(): Promise<ConnectionSnapshot>;
  mutate(action: ConnectionAction): Promise<ConnectionSnapshot>;
}
