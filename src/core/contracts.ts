/** Cross-feature identities are opaque and never imply authorization. */
export type PostRef = Readonly<{
  instanceId: string;
  postId: string;
}>;
export type AssetRef = Readonly<{
  assetId: string;
  contentRevision: string;
  generation: string | null;
}>;
export type RequestContext = Readonly<{
  signal?: AbortSignal;
}>;
export type PageRequest = Readonly<{
  limit: number;
  cursor?: string;
}>;
export type Page<T> = Readonly<{
  items: readonly T[];
  nextCursor: string | null;
  total: number | null;
}>;
export type CapabilityState = 'ready' | 'disabled' | 'unsupported' | 'forbidden' | 'unavailable' | 'blocked';
export type Capability = Readonly<{
  state: CapabilityState;
  reason: string;
}>;
export type ConnectionState = 'offline' | 'online' | 'degraded' | 'unknown';
export type Unsubscribe = () => void;
export type MutationOutcome<T> = Readonly<{
  kind: 'confirmed';
  value: T;
}> | Readonly<{
  kind: 'ambiguous';
  intentId: string;
  reconciliationRequired: true;
}>;
export type MediaRef = Readonly<{
  id: string;
  revision: string;
  safety: 'verified';
  kind: 'preview' | 'original';
}>;
export interface MediaAPI {
  resolve(ref: MediaRef, context?: RequestContext): Promise<Readonly<{
    sameOriginPath: string;
    expiresAt: string | null;
  }>>;
}
