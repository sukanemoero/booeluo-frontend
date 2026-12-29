import { createContext, useContext } from 'react';
import type { CoreResourceKind } from '../features/core-registry/index.ts';

export type KindCountEntry = Readonly<{ count: number; hasMore: boolean }>;
export type SharedAICounts = Readonly<Record<CoreResourceKind, KindCountEntry | null>>;

export const EMPTY_SHARED_AI_COUNTS: SharedAICounts = Object.freeze({
  connection: null,
  model: null,
  profile: null,
  strategy: null,
});

export const AICountsContext = createContext<SharedAICounts>(EMPTY_SHARED_AI_COUNTS);

export function useSharedAICounts(): SharedAICounts {
  return useContext(AICountsContext);
}
