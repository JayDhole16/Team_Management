import {
  createServer,
  request as httpRequest,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type OutgoingHttpHeaders,
  type Server,
  type ServerResponse,
} from 'node:http';
import { connect, type LookupFunction, type Socket } from 'node:net';
import type { Duplex } from 'node:stream';

/** What happens to one connection, decided by the caller (it also records misses). */
export interface ProxyJudge {
  /** True: connect. False: refuse (blocked). */
  allow(host: string): boolean;
}

export interface FilterProxyOptions {
  port: number;
  judge: ProxyJudge;
  /** Tests resolve made-up names to 127.0.0.1; real use leaves this out. */
  lookup?: LookupFunction;
  /** Tunnels and requests with no traffic for this long are closed. */
  idleTimeoutMs?: number;
  connectTimeoutMs?: number;
  maxConnections?: number;
  /** Never receives page contents; host names only at debug level by the caller. */
  log?: (message: string, meta?: Record<string, unknown>) => void;
}

export type ProxyStart = 'listening' | 'port-taken' | 'error';

export interface FilterProxy {
  start(): Promise<ProxyStart>;
  stop(): Promise<void>;
  readonly listening: boolean;
  /** The port actually used (differs from the option only when it was 0, in tests). */
  readonly port: number;
}

/** Headers that belong to one connection, never forwarded (RFC 9110 section 7.6.1). */
const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-connection',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

export function stripHopByHop(headers: IncomingHttpHeaders): OutgoingHttpHeaders {
  const listed = new Set(
    String(headers.connection ?? '')
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  );
  const out: OutgoingHttpHeaders = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined || HOP_BY_HOP.has(name) || listed.has(name)) continue;
    out[name] = value;
  }
  return out;
}

const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  );

/** The page a plain-http request gets when the site is not allowed. */
export function blockPage(host: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Not allowed</title></head><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem;color:#111"><h1 style="font-size:1.25rem">This website is not allowed on this company MacBook</h1><p>${escapeHtml(host)}</p><p>Ask the owner to add it on the Access rules page if you need it for work.</p></body></html>`;
}

const LOOPBACK_CLIENTS = new Set(['127.0.0.1', '::ffff:127.0.0.1', '::1']);

/** "host:443" or "[::1]:443" from a CONNECT line; null when malformed. */
export function parseConnectTarget(target: string): { host: string; port: number } | null {
  const m = /^(\[[0-9A-Fa-f:.]+\]|[^\s:[\]/@]+):(\d{1,5})$/.exec(target);
  if (!m?.[1] || !m[2]) return null;
  const port = Number(m[2]);
  if (port < 1 || port > 65535) return null;
  return { host: m[1], port };
}

const isLoopbackHost = (host: string) =>
  /^(localhost|127\.\d+\.\d+\.\d+|\[?::1\]?)$/i.test(host.replace(/\.$/, ''));

/** Where to connect: "localhost" names always mean this computer (never asked of the DNS,
 *  which could answer with another address for "x.localhost"). */
function upstreamHost(host: string): string {
  const bare = host.replace(/^\[|\]$/g, '');
  return /^(?:.+\.)?localhost\.?$/i.test(bare) ? '127.0.0.1' : bare;
}

/** An address that reaches this computer (127.x, ::1, 0.0.0.0 …). */
const isLocalAddress = (address: string | undefined) =>
  address !== undefined &&
  /^(?:::ffff:)?(?:127\.\d+\.\d+\.\d+|0\.0\.0\.0)$|^(?:::1|::)$/i.test(address);

/**
 * The website filter (PRD A-7): a local HTTP proxy on 127.0.0.1 that the Mac's system proxy
 * points at (set by the root helper). HTTPS is judged by the CONNECT host name only: the tunnel
 * is never opened or read, so there is no certificate interception and page contents are never
 * seen. Plain http is forwarded, or answered with a short "not allowed" page.
 */
export function createFilterProxy(options: FilterProxyOptions): FilterProxy {
  const idleTimeoutMs = options.idleTimeoutMs ?? 120_000;
  const connectTimeoutMs = options.connectTimeoutMs ?? 15_000;
  const log = options.log ?? (() => undefined);
  const sockets = new Set<Socket>();
  let listening = false;
  let actualPort = options.port;

  /** A connection back into this proxy would loop forever. */
  const isSelf = (host: string, port: number) => port === actualPort && isLoopbackHost(host);

  function refuse(socket: Duplex, status: string) {
    socket.end(`HTTP/1.1 ${status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
  }

  function onConnect(req: IncomingMessage, client: Duplex, head: Buffer) {
    const target = parseConnectTarget(req.url ?? '');
    if (!target || isSelf(target.host, target.port)) return refuse(client, '400 Bad Request');
    if (!options.judge.allow(target.host)) return refuse(client, '403 Forbidden');

    let open = false;
    const upstream = connect({
      host: upstreamHost(target.host),
      port: target.port,
      ...(options.lookup ? { lookup: options.lookup } : {}),
    });
    upstream.setTimeout(connectTimeoutMs);
    const close = () => {
      upstream.destroy();
      client.destroy();
    };
    upstream.once('connect', () => {
      // Another spelling of this proxy's own address ("127.1", "0.0.0.0"): a loop.
      if (upstream.remotePort === actualPort && isLocalAddress(upstream.remoteAddress)) {
        upstream.destroy();
        refuse(client, '400 Bad Request');
        return;
      }
      open = true;
      upstream.setTimeout(idleTimeoutMs);
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length > 0) upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
    upstream.on('timeout', close);
    upstream.on('error', () => {
      if (!open) refuse(client, '502 Bad Gateway');
      else close();
    });
    upstream.on('close', () => client.destroy());
    client.on('error', close);
    client.on('close', () => upstream.destroy());
  }

  function onRequest(req: IncomingMessage, res: ServerResponse) {
    let url: URL;
    try {
      url = new URL(req.url ?? '');
    } catch {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' });
      res.end('This is the Leaders Key website filter.');
      return;
    }
    const port = url.port ? Number(url.port) : 80;
    if (url.protocol !== 'http:' || isSelf(url.hostname, port)) {
      res.writeHead(400, { connection: 'close' });
      res.end();
      return;
    }
    if (!options.judge.allow(url.hostname)) {
      res.writeHead(403, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
        connection: 'close',
      });
      res.end(blockPage(url.hostname));
      return;
    }
    const upstream = httpRequest(
      {
        host: upstreamHost(url.hostname),
        port,
        method: req.method,
        path: `${url.pathname}${url.search}`,
        // The host that was judged, never a different Host header from the client.
        headers: { ...stripHopByHop(req.headers), host: url.host },
        timeout: connectTimeoutMs,
        ...(options.lookup ? { lookup: options.lookup } : {}),
      },
      (up) => {
        try {
          res.writeHead(up.statusCode ?? 502, stripHopByHop(up.headers));
        } catch {
          // An answer Node cannot pass on (odd status or header): never crash the agent.
          up.destroy();
          res.destroy();
          return;
        }
        up.pipe(res);
        up.on('error', () => res.destroy());
      },
    );
    upstream.on('socket', (socket: Socket) => {
      socket.once('connect', () => {
        if (socket.remotePort === actualPort && isLocalAddress(socket.remoteAddress)) {
          upstream.destroy(new Error('loop'));
        }
      });
    });
    upstream.on('timeout', () => upstream.destroy(new Error('timeout')));
    upstream.on('error', () => {
      if (!res.headersSent) {
        res.writeHead(502, { connection: 'close' });
        res.end();
      } else {
        res.destroy();
      }
    });
    req.pipe(upstream);
    req.on('error', () => upstream.destroy());
  }

  const server: Server = createServer(onRequest);
  server.maxConnections = options.maxConnections ?? 1024;
  server.on('connect', onConnect);
  // WebSockets over plain http are not supported through the filter.
  server.on('upgrade', (_req: IncomingMessage, socket: Duplex) => socket.destroy());
  server.on('clientError', (_err, socket: Duplex) => socket.destroy());
  // Errors while starting are handled by start(); a later one must not crash the agent.
  server.on('error', (err: NodeJS.ErrnoException) => {
    if (listening) log('website filter error', { code: err.code });
  });
  server.on('connection', (socket: Socket) => {
    // Bound to 127.0.0.1 already; never serve anything else.
    if (!LOOPBACK_CLIENTS.has(socket.remoteAddress ?? '')) {
      socket.destroy();
      return;
    }
    sockets.add(socket);
    socket.setTimeout(idleTimeoutMs, () => socket.destroy());
    socket.on('close', () => sockets.delete(socket));
  });

  return {
    get listening() {
      return listening;
    },
    get port() {
      return actualPort;
    },
    start() {
      if (listening) return Promise.resolve<ProxyStart>('listening');
      return new Promise<ProxyStart>((resolve) => {
        const onError = (err: NodeJS.ErrnoException) => {
          server.off('listening', onListening);
          log('website filter could not start', { code: err.code });
          resolve(err.code === 'EADDRINUSE' ? 'port-taken' : 'error');
        };
        const onListening = () => {
          server.off('error', onError);
          listening = true;
          const address = server.address();
          if (address && typeof address === 'object') actualPort = address.port;
          resolve('listening');
        };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(options.port, '127.0.0.1');
      });
    },
    stop() {
      if (!listening) return Promise.resolve();
      listening = false;
      return new Promise<void>((resolve) => {
        server.close(() => resolve());
        for (const socket of sockets) socket.destroy();
        sockets.clear();
      });
    },
  };
}
