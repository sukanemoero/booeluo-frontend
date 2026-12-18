export type ProfileSummary = Readonly<{ id: string; name: string; url: string; clientConfigured: boolean; adminConfigured: boolean; privateCA: boolean }>;
export type ProbeState = 'accepted' | 'denied' | 'unavailable' | 'invalid_response' | 'not_configured' | 'not_checked' | 'not_applicable';
export type NetworkMode = 'native' | 'host' | 'bridge' | 'none';
export type ConnectionDiagnostics = Readonly<{ policy: ProbeState; dns: ProbeState; tcp: ProbeState; tls: ProbeState }>;
export type KeyProvider = 'passphrase' | 'secret-service' | 'secret-file';
export type ConnectionSnapshot = Readonly<{
  keyProvider: KeyProvider;
  networkMode: NetworkMode;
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
  probe?: Readonly<{ id: string; health: ProbeState; client: ProbeState; admin: ProbeState; diagnostics: ConnectionDiagnostics; reason: string | null }>;
}>;
type Action =
  | { action: 'initialize' | 'lock' }
  | { action: 'save'; id: string | null; name: string; url: string; clientToken: string | null; adminToken: string | null; removeAdmin: boolean; caMode?: 'system' | 'private'; caPem?: string | null }
  | { action: 'apply'; id: string | null; reconciled: boolean }
  | { action: 'test' | 'remove'; id: string }
  | { action: 'importLegacy'; name: string };
export type ConnectionAction = Action & { expectedRevision: number | null };
export interface ConnectionAPI {
  read(): Promise<ConnectionSnapshot>;
  mutate(action: ConnectionAction): Promise<ConnectionSnapshot>;
}
