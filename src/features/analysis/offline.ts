import { offline } from '../../core/errors.ts';
import type { AnalysisAPI } from './contract.ts';
export function createOfflineAnalysisAPI(): AnalysisAPI { return { getAnalysis: (_ref, context) => offline(context?.signal), requestReprocessing: (_ref, _intent, context) => offline(context?.signal) }; }
