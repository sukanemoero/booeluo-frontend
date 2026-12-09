import type { UploadPlanCatalog } from '../../core/upload-plans.ts';
import type { MessagingObservation } from './messaging-model.ts';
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
  /** Legacy summary for the system status badge only. */
  aiPlanAvailable?: boolean | null;
  uploadPlans?: UploadPlanCatalog | null;
  messaging?: MessagingObservation | null;
}>;
export interface SystemAPI {
  readHealth(context?: RequestContext): Promise<SystemHealth>;
}
