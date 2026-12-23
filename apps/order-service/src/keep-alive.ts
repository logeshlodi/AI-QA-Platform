// How long the HTTP server keeps an idle connection open for its next request.
import type http from 'node:http';

/**
 * Longer than the clients in front of this service keep theirs (Caddy: 2 minutes), so the client is the
 * one to close an idle connection. With Node's default of 5 seconds the server closed it, sometimes just
 * as the next request arrived: "connection reset by peer", and the request was lost. Clients retry a GET
 * by themselves but not a PUT or a POST, so on 23 Dec one lost product update failed a load test.
 */
export const KEEP_ALIVE_MS = 125_000;

export function keepIdleConnections(server: http.Server): void {
  server.keepAliveTimeout = KEEP_ALIVE_MS;
}
