import { offline } from '../../core/errors.ts';
import type { SearchAPI } from './contract.ts';
export function createOfflineSearchAPI(): SearchAPI { return { listSpaces: (context) => offline(context?.signal), search: (_query, context) => offline(context?.signal) }; }
