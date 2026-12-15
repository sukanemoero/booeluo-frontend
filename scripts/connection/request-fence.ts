import type { ServerResponse } from 'node:http';

/** A local generation owns every admitted proxy request. Closing a read
 * ends its old upstream stream via the gateway's response-close handler.
 * A transport failure on a write is not evidence of non-acceptance.
 */
export class RequestFence {
  private readonly reads = new Set<ServerResponse>();
  private readonly writes = new Set<ServerResponse>();
  private uncertain = false;
  get activeWrites(): number { return this.writes.size; }
  get uncertainWrites(): boolean { return this.uncertain; }

  track(response: ServerResponse, mutating: boolean): () => void {
    const requests = mutating ? this.writes : this.reads;
    requests.add(response);
    const finish = () => {
      if (!requests.delete(response)) return;
      response.removeListener('finish', finish);
      response.removeListener('close', finish);
      if (mutating && (!response.writableFinished || response.statusCode >= 500)) this.uncertain = true;
    };
    response.once('finish', finish);
    response.once('close', finish);
    return () => {
      requests.delete(response);
      response.removeListener('finish', finish);
      response.removeListener('close', finish);
    };
  }

  /** Called only after the manager has synchronously verified no writes
   * remain and, where necessary, received explicit reconciliation consent.
   */
  advance(): void {
    this.closeReads();
    this.uncertain = false;
  }

  closeReads(): void {
    for (const response of this.reads) response.destroy();
    this.reads.clear();
  }
}
