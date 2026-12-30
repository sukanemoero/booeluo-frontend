import type { UploadPlanCatalog } from '../../core/upload-plans.ts';
import { AppError } from '../../core/errors.ts';
import type { MessagingObservation } from './messaging-model.ts';
import type { ConnectionState, RequestContext } from '../../core/contracts.ts';
export type HealthDetail = Readonly<{ label: string; value: string }>;
export type ServiceHealth = Readonly<{
  id: 'security' | 'core' | 'backend' | 'processing' | 'booru' | 'scanner' | 'workers' | 'ai';
  state: ConnectionState | 'disabled';
  reason: string;
  details?: readonly HealthDetail[];
}>;
/** HTTP observations are client-observed GET durations, never ICMP or inference latency. */
export const probePaths = ['/v1/frontend/readiness','/health/live','/health/ready','/v1/booru/posts','/core/v1/posts','/core/v1/readiness','/v1/system/health','/v1/system/ai','/v1/frontend/diagnostics','/v1/system/messaging'] as const;
export type ProbePath = typeof probePaths[number];
export type ProbeObservation = Readonly<{ path: ProbePath; state: 'responded' | 'unknown' | 'unavailable'; elapsedMs: number | null; reason: string }>;
/** Retain failed probe observations while preserving the existing AppError contract. */
export class HealthProbeError extends AppError {
  readonly probes: readonly ProbeObservation[];
  constructor(error:AppError,probes:readonly ProbeObservation[]){
    super(error.code,error.message,error.retryable,error.backendCode,error.requestId);
    this.probes=probes;
  }
}
export type SystemHealth = Readonly<{
  state: 'online' | 'degraded';
  services: readonly ServiceHealth[];
  observedAt: string;
  probes?: readonly ProbeObservation[];
  /** Legacy summary for the system status badge only. */
  aiPlanAvailable?: boolean | null;
  uploadPlans?: UploadPlanCatalog | null;
  messaging?: MessagingObservation | null;
}>;
export interface SystemAPI {
  readHealth(context?: RequestContext): Promise<SystemHealth>;
}
