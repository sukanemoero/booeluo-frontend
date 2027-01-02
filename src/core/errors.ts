export type ErrorCode = 'offline' | 'unauthenticated' | 'forbidden' | 'not_found' | 'conflict' | 'validation' | 'rate_limited' | 'unavailable' | 'timeout' | 'acceptance_unknown' | 'unsupported' | 'canceled' | 'unknown';
export type FieldError = Readonly<{ path: string; message: string }>;
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly retryable: boolean;
  readonly backendCode: string | null;
  readonly requestId: string | null;
  readonly httpStatus: number | null;
  readonly fieldErrors: readonly FieldError[];
  constructor(
    code: ErrorCode,
    safeMessage: string,
    retryable = false,
    backendCode: string | null = null,
    requestId: string | null = null,
    httpStatus: number | null = null,
    fieldErrors: readonly FieldError[] = [],
  ) {
    super(safeMessage);
    this.name = 'AppError';
    this.code = code;
    this.retryable = retryable;
    this.backendCode = backendCode;
    this.requestId = requestId;
    this.httpStatus = httpStatus;
    this.fieldErrors = Object.freeze([...fieldErrors]);
  }
}
export function abortIfNeeded(signal?: AbortSignal): void {
  if (signal?.aborted)
    throw new AppError('canceled', 'Request canceled.');
}
export function offline<T>(signal?: AbortSignal): Promise<T> {
  try {
    abortIfNeeded(signal);
  }
  catch (error) {
    return Promise.reject(error);
  }
  return Promise.reject(new AppError('offline', 'No backend adapter is installed.', false));
}
/** Do not display arbitrary exception messages, URLs, paths, or server payloads. */
export function safeError(error: unknown): AppError {
  if (error instanceof AppError)
    return error;
  if (error instanceof DOMException && error.name === 'AbortError')
    return new AppError('canceled', 'Request canceled.');
  return new AppError('unknown', 'The operation could not be completed.');
}
