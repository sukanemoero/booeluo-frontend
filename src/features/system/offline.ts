import { offline } from '../../core/errors.ts';
import type { SystemAPI } from './contract.ts';
export function createOfflineSystemAPI(): SystemAPI { return { readHealth: (context) => offline(context?.signal) }; }
