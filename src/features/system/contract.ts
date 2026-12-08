import type { ConnectionState, RequestContext } from '../../core/contracts.ts';
export type HealthDetail = Readonly<{ label: string; value: string }>;
export type ServiceHealth = Readonly<{
  id: 'processing' | 'booru' | 'scanner' | 'workers' | 'ai';
  state: ConnectionState | 'disabled';
  reason: string;
  details?: readonly HealthDetail[];
}>;
export type SystemHealth = Readonly<{
  state: 'online' | 'degraded';
  services: readonly ServiceHealth[];
  observedAt: string;
  /** null or absent means the upload plan has not been confirmed. */
  aiPlanAvailable?: boolean | null;
}>;
export interface SystemAPI {
  readHealth(context?: RequestContext): Promise<SystemHealth>;
}
