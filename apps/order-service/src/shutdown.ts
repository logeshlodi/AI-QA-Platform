import type http from 'node:http';
import type { Socket } from 'node:net';

/**
 * Graceful shutdown for the HTTP server: stop taking new connections, let the requests already in
 * flight finish, close idle keep-alive connections at once, and after `timeoutMs` close whatever is
 * left so a stuck client cannot hold the process up. Kubernetes sends SIGTERM and waits 30 s by
 * default before SIGKILL, so the default here stays well under that.
 *
 * Track the sockets from the start (`trackConnections`), because only then is it known which ones
 * are busy when the signal comes.
 */
export function trackConnections(server: http.Server): (timeoutMs?: number) => Promise<void> {
  const busy = new Map<Socket, boolean>();
  server.on('connection', (socket: Socket) => {
    busy.set(socket, false);
    socket.on('close', () => busy.delete(socket));
  });
  server.on('request', (req: http.IncomingMessage, res: http.ServerResponse) => {
    busy.set(req.socket, true);
    res.on('finish', () => {
      busy.set(req.socket, false);
      // Once shutting down, a connection whose request is answered is closed, not kept alive.
      if (closing) req.socket.end();
    });
  });

  let closing = false;
  return (timeoutMs = 10_000) =>
    new Promise<void>((resolve) => {
      closing = true;
      const timer = setTimeout(() => {
        for (const socket of busy.keys()) socket.destroy();
      }, timeoutMs);
      timer.unref();
      server.close(() => {
        clearTimeout(timer);
        resolve();
      });
      for (const [socket, isBusy] of busy) if (!isBusy) socket.end();
    });
}
