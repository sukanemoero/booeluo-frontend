import { AppError } from '../../core/errors.ts';
import { apiPath, responseError, invalidResponse, type AuthTransportOptions } from './client.ts';
export type StreamFrame = Readonly<{ id: string | null; event: string; data: string }>;
export interface EventStreamTransport {
  read(path: string, after: string | null, signal: AbortSignal, onFrame: (frame: StreamFrame) => boolean, onOpen: () => void): Promise<void>;
}
/** One bounded SSE parser, independent of job events and reconnect policy. */
export class EventFrameParser {
  private pending = '';
  private id: string | null = null;
  private event = 'message';
  private data: string[] = [];
  private size = 0;
  push(chunk: string, emit: (frame: StreamFrame) => boolean): boolean {
    this.pending += chunk;
    let index: number;
    while ((index = this.pending.indexOf('\n')) >= 0) {
      const line = this.pending.slice(0, index).replace(/\r$/, '');
      this.pending = this.pending.slice(index + 1);
      this.size += line.length + 1;
      if (this.size > 131072) return invalidResponse();
      if (line === '') {
        const frame = { id: this.id, event: this.event, data: this.data.join('\n') };
        const send = this.data.length > 0;
        this.event = 'message'; this.data = []; this.size = 0;
        if (send && !emit(frame)) return false;
        continue;
      }
      if (line.startsWith(':')) continue;
      const colon = line.indexOf(':');
      const field = colon < 0 ? line : line.slice(0, colon);
      const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
      if (field === 'id' && !value.includes('\0')) this.id = value;
      if (field === 'event') this.event = value;
      if (field === 'data') this.data.push(value);
    }
    if (this.pending.length + this.size > 131072) return invalidResponse();
    return true;
  }
}
export function createEventStreamTransport(request: typeof fetch = fetch, auth: Pick<AuthTransportOptions, 'credentials'> = {}): EventStreamTransport {
  const credentials = auth.credentials ?? 'omit';
  return { async read(path, after, signal, onFrame, onOpen) {
    if (signal.aborted) throw new AppError('canceled', '事件訂閱已取消。');
    const headers: Record<string, string> = { Accept: 'text/event-stream' };
    if (after !== null) headers['Last-Event-ID'] = after;
    const response = await request(apiPath(path), { headers, signal, credentials, cache: 'no-store', redirect: 'error' });
    if (!response.ok) throw responseError(response.status);
    if (!response.body || response.headers.get('content-type')?.split(';')[0]?.trim() !== 'text/event-stream') return invalidResponse();
    const reader = response.body.getReader();
    const parser = new EventFrameParser();
    const decoder = new TextDecoder();
    try {
      onOpen();
      while (!signal.aborted) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!parser.push(decoder.decode(value, { stream: true }), onFrame)) break;
      }
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  } };
}
