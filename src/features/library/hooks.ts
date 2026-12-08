import { useCallback } from 'react';
import type { PostRef } from '../../core/contracts.ts';
import { useRequest } from '../../shared/use-request.ts';
import type { LibraryAPI } from './contract.ts';
export function usePosts(api: LibraryAPI, tags: string, sort: 'newest' | 'oldest', limit: number, favorites = false, cursor?: string) {
  return useRequest(useCallback((signal: AbortSignal) => api.listPosts({ tags, sort, limit, ...(cursor ? { cursor } : {}), ...(favorites ? { collection: 'favorites' as const } : {}) }, { signal }), [api, tags, sort, limit, favorites, cursor]));
}
export function usePost(api: LibraryAPI, ref: PostRef) {
  const { instanceId, postId } = ref;
  return useRequest(useCallback((signal: AbortSignal) => api.getPost({ instanceId, postId }, { signal }), [api, instanceId, postId]));
}
