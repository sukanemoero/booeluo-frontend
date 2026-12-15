import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import { isIP, type LookupFunction } from 'node:net';
import type { TLSSocket } from 'node:tls';
import { EndpointError, permittedAddress } from './endpoint.ts';

export type TransportCheck = 'accepted' | 'denied' | 'unavailable' | 'not_checked' | 'not_applicable';
export type TransportStage = 'policy' | 'dns' | 'tcp' | 'tls';
type Observe = (stage: TransportStage, result: TransportCheck) => void;
/** Both probes and proxy requests use the same pinned lookup. No secondary
 * DNS resolution, redirects, connection pooling or ambient proxy routing.
 * TLS retains the original URL hostname for certificate verification.
 */
export function requestBackend(target: URL, caPem: string | null, options: http.RequestOptions, onResponse: (response: http.IncomingMessage) => void, observe: Observe = () => {}): http.ClientRequest {
  const literal = isIP(target.hostname) === 4;
  const secure = target.protocol === 'https:';
  if (literal) {
    observe('dns', 'not_applicable');
    if (!permittedAddress(target.hostname, target)) { observe('policy', 'denied'); throw new EndpointError('endpoint_address_blocked'); }
    observe('policy', 'accepted');
  }
  if (!secure) observe('tls', 'not_applicable');
  const lookup: LookupFunction = (hostname, settings, callback) => {
    if (hostname !== target.hostname) { observe('policy','denied'); callback(new EndpointError('endpoint_address_blocked'), '', 4); return; }
    dns.lookup(hostname, { family: 4, all: true }, (error, records) => {
      if (error || !records.length) { observe('dns','unavailable'); callback(error ?? new EndpointError('endpoint_dns_unavailable'), '', 4); return; }
      observe('dns','accepted');
      if (records.some(record => record.family !== 4 || !permittedAddress(record.address, target))) {
        observe('policy','denied'); callback(new EndpointError('endpoint_address_blocked'), '', 4); return;
      }
      const selected = records[0]!;
      observe('policy','accepted');
      callback(null, settings.all ? [selected] : selected.address, 4);
    });
  };
  const requestOptions: https.RequestOptions = {
    ...options, hostname: target.hostname, port: target.port || (secure ? 443 : 80),
    // Explicit family 4 disables family autoselection; the pinned lookup
    // independently rejects non-IPv4 and prohibited destinations.
    protocol: target.protocol, agent: false, family: 4, lookup,
    ...(secure ? { rejectUnauthorized: true, ...(caPem ? { ca: caPem } : {}) } : {}),
  };
  const request = (secure ? https : http).request(requestOptions, onResponse);
  let phase: TransportStage = literal ? 'tcp' : 'dns';
  let connected = false;
  const deadline = setTimeout(() => request.destroy(new EndpointError('endpoint_connect_timeout')), 5000);
  const clearDeadline = () => clearTimeout(deadline);
  request.once('socket', socket => {
    socket.once('lookup', (error) => {
      if (!error) phase = 'tcp';
      else if ((error as NodeJS.ErrnoException).code === 'endpoint_address_blocked') phase = 'policy';
    });
    socket.once('connect', () => {
      observe('tcp','accepted'); phase = 'tls';
      if (!secure) { connected = true; clearDeadline(); }
    });
    if (secure) (socket as TLSSocket).once('secureConnect', () => {
      observe('tls','accepted'); connected = true; clearDeadline();
    });
  });
  request.once('error', (error: NodeJS.ErrnoException) => {
    clearDeadline();
    if (!connected) {
      if (error.code === 'endpoint_address_blocked') observe('policy','denied');
      else observe(phase, phase === 'tls' && /CERT|TLS|SELF_SIGNED|UNABLE_TO_VERIFY|DEPTH_ZERO|HOSTNAME/.test(error.code ?? '') ? 'denied' : 'unavailable');
    }
  });
  request.once('response', clearDeadline);
  request.once('close', clearDeadline);
  return request;
}
