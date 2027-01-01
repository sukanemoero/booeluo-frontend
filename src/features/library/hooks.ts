import { useCallback } from 'react';
import type { PostRef } from '../../core/contracts.ts';
import { useRequest } from '../../shared/use-request.ts';
import type { LibraryAPI, PostSort } from './contract.ts';
export function usePosts(
  api: LibraryAPI,
  tags: string,
  sort: PostSort,
  limit: number,
  favorites = false,
  cursor?: string,
  rating?: 's' | 'q' | 'e',
  match?: 'exact' | 'contains',
  exclude?: string,
) {
  return useRequest(useCallback(
    (signal: AbortSignal) => api.listPosts({
      tags,
      sort,
      limit,
      ...(cursor ? { cursor } : {}),
      ...(favorites ? { collection: 'favorites' as const } : {}),
      ...(rating ? { rating } : {}),
      ...(match ? { match } : {}),
      ...(exclude ? { exclude } : {}),
    }, { signal }),
    [api, tags, sort, limit, favorites, cursor, rating, match, exclude],
  ));
}
export function usePost(api: LibraryAPI, ref: PostRef) {
  const { instanceId, postId } = ref;
  return useRequest(useCallback((signal: AbortSignal) => api.getPost({ instanceId, postId }, { signal }), [api, instanceId, postId]));
}
