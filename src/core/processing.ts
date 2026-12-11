/** Shared read models for Jobs and Upload. These are observed facts, not ETA. */
export type JobOutcome = 'in_progress' | 'succeeded' | 'partial' | 'failed' | 'canceled' | 'superseded';
export type JobProgress = Readonly<{
  completed: number;
  known: number;
  expansionFinal: boolean;
  stateCounts: Readonly<Record<string, number>> | null;
  activeStepIds: readonly string[] | null;
}>;
export type ProviderAttempt = Readonly<{
  id: string;
  capability: string | null;
  requestClass: string | null;
  connection: string | null;
  model: string | null;
  state: string | null;
  httpStatus: number | null;
  durationMs: number | null;
  errorCode: string | null;
  failureClass: string | null;
  costStatus: string | null;
  settlement: string | null;
  createdAt: string | null;
  finishedAt: string | null;
  routing: Readonly<{ only: readonly string[]; requireParameters: boolean | null; dataCollection: string | null; zdr: boolean | null; allowFallbacks: boolean | null }>;
}>;
export type StepExecution = Readonly<{
  attempt: number;
  phase: string | null;
  phaseObservedAt: string | null;
  firstCheckpointAt: string | null;
  phaseEventSeq: number | null;
  workerRole: string | null;
  progress: Readonly<{ unit: 'items'; completed: number; total: number }> | null;
  provider: ProviderAttempt | null;
  providerRequestCount: number;
}>;
const phaseNames: Readonly<Record<string, string>> = Object.freeze({
  handler_running: '工作處理', profile_validation: 'Profile 驗證', input_preparation: '輸入準備', transfer_approval: '外傳授權檢查',
  batch_prepare: '批次準備', batch_validate: '批次驗證', budget_reservation: '預算保留', provider_request_record: '記錄請求',
  provider_call: 'Provider 呼叫', provider_request_encoding: '請求編碼', provider_http_exchange: 'HTTP 傳送／等待',
  provider_response_read: '讀取回應', provider_response_validation: '回應驗證', provider_settlement: '預算結算', handler_finalize: '工作收尾', result_commit: '提交結果',
});
export function phaseLabel(phase: string): string { return Object.hasOwn(phaseNames, phase) ? phaseNames[phase]! : phase; }
