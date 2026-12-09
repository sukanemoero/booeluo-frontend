/** Adaptive recall is bounded by the server's existing AdaptiveOptions contract. */
export const maxCandidateWindow = 128;
export const searchDepths = ['fast', 'balanced', 'deep'] as const;
export type SearchDepth = typeof searchDepths[number];

export function validCandidateWindow(window: number, topK: number): boolean {
  return Number.isSafeInteger(topK) && topK >= 1 && topK <= 100 &&
    Number.isSafeInteger(window) && window >= topK && window <= maxCandidateWindow;
}

/** Change recall depth, not the number returned, the intent, or provider policy. */
export function recallWindow(depth: SearchDepth, topK: number): number {
  if (!validCandidateWindow(topK, topK)) throw new RangeError('Invalid top_k');
  if (depth === 'fast') return topK;
  if (depth === 'deep') return maxCandidateWindow;
  return Math.min(maxCandidateWindow, Math.max(topK * 2, 40));
}
