import { offline } from '../../core/errors.ts';
import type { LibraryAPI } from './contract.ts';
export function createOfflineLibraryAPI(): LibraryAPI {
  return {
    listPosts: (_query, context) => offline(context?.signal),
    getPost: (_ref, context) => offline(context?.signal),
    listTags: (_query, context) => offline(context?.signal),
    listPools: (_query, context) => offline(context?.signal),
    getPool: (_id, _query, context) => offline(context?.signal),
    listHistory: (_query, context) => offline(context?.signal),
    updateMetadata: (_ref, _intent, context) => offline(context?.signal),
    setFavorite: (_ref, _intent, context) => offline(context?.signal),
  };
}
