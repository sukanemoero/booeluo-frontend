import type { ConnectionState, RequestContext } from '../../core/contracts.ts';
export type ServiceHealth = Readonly<{
  id: 'processing' | 'booru' | 'scanner' | 'workers' | 'ai';
  state: ConnectionState;
  reason: string;
}>;
export type SystemHealth = Readonly<{
  state: 'online' | 'degraded';
  services: readonly ServiceHealth[];
  observedAt: string;
}>;
export interface SystemAPI {
  readHealth(context?: RequestContext): Promise<SystemHealth>;
}
