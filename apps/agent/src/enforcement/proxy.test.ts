import { createServer as createHttpServer, type Server as HttpServer } from 'node:http';
import { connect, createServer, type LookupFunction, type Server } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
  blockPage,
  createFilterProxy,
  parseConnectTarget,
  stripHopByHop,
  type FilterProxy,
} from './proxy';

/** Every made-up name resolves to this computer, so tests never touch the network. */
const lookup: LookupFunction = (_host, options, callback) => {
  if (typeof options === 'object' && options.all) {
    (callback as (e: null, a: { address: string; family: number }[]) => void)(null, [
      { address: '127.0.0.1', family: 4 },
    ]);
  } else {
    callback(null, '127.0.0.1', 4);
  }
};

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()?.();
});

function listen<T extends Server | HttpServer>(server: T): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const a = server.address();
      resolve(typeof a === 'object' && a ? a.port : 0);
    });
    cleanups.push(
      () =>
        new Promise((done) => {
          server.close(() => done());
          if ('closeAllConnections' in server) server.closeAllConnections();
        }),
    );
  });
}

/** A TCP server that echoes back, standing in for an HTTPS site. */
async function echoServer(): Promise<number> {
  const server = createServer((s) => s.pipe(s));
  return listen(server);
}

async function startProxy(allowed: (host: string) => boolean, seen: string[] = []) {
  const proxy = createFilterProxy({
    port: 0,
    lookup,
    judge: {
      allow: (host) => {
        seen.push(host);
        return allowed(host);
      },
    },
  });
  expect(await proxy.start()).toBe('listening');
  cleanups.push(() => proxy.stop());
  return proxy;
}

/** Sends raw bytes to the proxy and collects the answer until it closes or `until` matches. */
function raw(proxy: FilterProxy, text: string, until?: RegExp, after?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const s = connect(proxy.port, '127.0.0.1');
    let got = '';
    let sentAfter = false;
    s.on('data', (d) => {
      got += d.toString('latin1');
      if (after && !sentAfter && /\r\n\r\n/.test(got)) {
        sentAfter = true;
        s.write(after);
        return;
      }
      if (until?.test(got)) {
        s.destroy();
        resolve(got);
      }
    });
    s.on('error', reject);
    s.on('close', () => resolve(got));
    s.write(text);
  });
}

describe('website filter proxy (real loopback sockets)', () => {
  it('opens a tunnel for an allowed host and passes bytes both ways', async () => {
    const target = await echoServer();
    const seen: string[] = [];
    const proxy = await startProxy((h) => h === 'github.com', seen);
    const answer = await raw(
      proxy,
      `CONNECT github.com:${target} HTTP/1.1\r\nHost: github.com:${target}\r\n\r\n`,
      /hello-tls/,
      'hello-tls',
    );
    expect(answer).toMatch(/^HTTP\/1\.1 200 Connection Established\r\n\r\n/);
    expect(answer).toContain('hello-tls');
    expect(seen).toEqual(['github.com']);
  });

  it('refuses a tunnel to a host that is not allowed, without connecting', async () => {
    let connected = false;
    const server = createServer((s) => {
      connected = true;
      s.destroy();
    });
    const target = await listen(server);
    const proxy = await startProxy(() => false);
    const answer = await raw(proxy, `CONNECT youtube.com:${target} HTTP/1.1\r\n\r\n`);
    expect(answer).toMatch(/^HTTP\/1\.1 403 Forbidden/);
    expect(connected).toBe(false);
  });

  it('forwards plain http without hop-by-hop headers', async () => {
    let received: Record<string, unknown> = {};
    const site = createHttpServer((req, res) => {
      received = { ...req.headers, url: req.url, method: req.method };
      res.writeHead(200, { 'content-type': 'text/plain', 'x-site': 'yes' });
      res.end('site body');
    });
    const sitePort = await listen(site);
    const proxy = await startProxy(() => true);
    const answer = await raw(
      proxy,
      `GET http://docs.example.com:${sitePort}/a/b?c=1 HTTP/1.1\r\nHost: docs.example.com:${sitePort}\r\nProxy-Authorization: Basic eDp5\r\nProxy-Connection: keep-alive\r\nConnection: close, X-Secret\r\nX-Secret: 1\r\nX-Keep: 2\r\n\r\n`,
      /site body/,
    );
    expect(answer).toMatch(/^HTTP\/1\.1 200/);
    expect(answer).toContain('x-site: yes');
    expect(received).toMatchObject({ url: '/a/b?c=1', method: 'GET', 'x-keep': '2' });
    expect(received).not.toHaveProperty('proxy-authorization');
    expect(received).not.toHaveProperty('proxy-connection');
    expect(received).not.toHaveProperty('x-secret');
  });

  it('answers a blocked plain-http site with the escaped block page', async () => {
    const proxy = await startProxy(() => false);
    const answer = await raw(
      proxy,
      `GET http://bad.example/ HTTP/1.1\r\nHost: bad.example\r\n\r\n`,
    );
    expect(answer).toMatch(/^HTTP\/1\.1 403/);
    expect(answer).toContain('not allowed on this company MacBook');
    expect(answer).toContain('bad.example');
    expect(blockPage('<script>x</script>')).not.toContain('<script>');
  });

  it('refuses requests that are not proxy requests, and loops back into itself', async () => {
    const seen: string[] = [];
    const proxy = await startProxy(() => true, seen);
    expect(await raw(proxy, 'GET / HTTP/1.1\r\nHost: x\r\n\r\n')).toMatch(/^HTTP\/1\.1 400/);
    expect(await raw(proxy, `CONNECT 127.0.0.1:${proxy.port} HTTP/1.1\r\n\r\n`)).toMatch(
      /^HTTP\/1\.1 400/,
    );
    expect(
      await raw(proxy, `GET http://localhost:${proxy.port}/ HTTP/1.1\r\nHost: x\r\n\r\n`),
    ).toMatch(/^HTTP\/1\.1 400/);
    expect(await raw(proxy, 'CONNECT no-port.example HTTP/1.1\r\n\r\n')).toMatch(/^HTTP\/1\.1 400/);
    // Garbage is dropped by the HTTP parser: the connection just closes.
    expect(await raw(proxy, 'CONNECT not a target HTTP/1.1\r\n\r\n')).not.toMatch(/200/);
    expect(seen).toEqual([]);
  });

  it('forwards the host that was judged, never a different Host header', async () => {
    let host: unknown;
    const site = createHttpServer((req, res) => {
      host = req.headers.host;
      res.end('ok');
    });
    const sitePort = await listen(site);
    const proxy = await startProxy((h) => h === 'docs.example.com');
    await raw(
      proxy,
      `GET http://docs.example.com:${sitePort}/ HTTP/1.1\r\nHost: blocked.example\r\nConnection: close\r\n\r\n`,
      /ok$/,
    );
    expect(host).toBe(`docs.example.com:${sitePort}`);
  });

  it('refuses other spellings of its own address as loops', async () => {
    const proxy = await startProxy(() => true);
    // "127.1" and a name that resolves to this computer both reach the filter itself.
    for (const host of ['127.1', 'loop.example']) {
      expect(await raw(proxy, `CONNECT ${host}:${proxy.port} HTTP/1.1\r\n\r\n`)).toMatch(
        /^HTTP\/1\.1 400/,
      );
    }
  });

  it('"localhost" names go to this computer without asking the DNS', async () => {
    const target = await echoServer();
    const noDns: LookupFunction = (_host, _options, callback) =>
      callback(Object.assign(new Error('no DNS in this test'), { code: 'ENOTFOUND' }), '', 4);
    const proxy = createFilterProxy({ port: 0, lookup: noDns, judge: { allow: () => true } });
    expect(await proxy.start()).toBe('listening');
    cleanups.push(() => proxy.stop());
    const answer = await raw(
      proxy,
      `CONNECT app.localhost:${target} HTTP/1.1\r\n\r\n`,
      /ping/,
      'ping',
    );
    expect(answer).toMatch(/^HTTP\/1\.1 200/);
  });

  it('a tunnel to a closed port gets 502', async () => {
    const server = createServer();
    const port = await listen(server);
    await cleanups.pop()?.();
    const proxy = await startProxy(() => true);
    expect(await raw(proxy, `CONNECT gone.example:${port} HTTP/1.1\r\n\r\n`)).toMatch(
      /^HTTP\/1\.1 502/,
    );
  });

  it('reports a port that another program holds', async () => {
    const squatter = createServer();
    const port = await listen(squatter);
    const proxy = createFilterProxy({ port, judge: { allow: () => true } });
    expect(await proxy.start()).toBe('port-taken');
    expect(proxy.listening).toBe(false);
    // Once the port is free, starting again works.
    await cleanups.pop()?.();
    expect(await proxy.start()).toBe('listening');
    cleanups.push(() => proxy.stop());
  });

  it('stop closes open tunnels', async () => {
    const target = await echoServer();
    const proxy = await startProxy(() => true);
    const s = connect(proxy.port, '127.0.0.1');
    await new Promise<void>((resolve) => {
      s.once('data', () => resolve());
      s.write(`CONNECT a.example:${target} HTTP/1.1\r\n\r\n`);
    });
    const closed = new Promise<void>((resolve) => s.once('close', () => resolve()));
    await proxy.stop();
    await closed;
    expect(proxy.listening).toBe(false);
  });
});

describe('proxy helpers', () => {
  it('parses CONNECT targets', () => {
    expect(parseConnectTarget('github.com:443')).toEqual({ host: 'github.com', port: 443 });
    expect(parseConnectTarget('[::1]:8443')).toEqual({ host: '[::1]', port: 8443 });
    for (const bad of ['github.com', 'a:0', 'a:70000', 'user@a:443', 'a/b:443', ':443', 'a b:1']) {
      expect(parseConnectTarget(bad), bad).toBeNull();
    }
  });

  it('drops hop-by-hop headers and those named in Connection', () => {
    expect(
      stripHopByHop({
        connection: 'x-one',
        'x-one': '1',
        'keep-alive': 'timeout=5',
        'transfer-encoding': 'chunked',
        host: 'a',
        'set-cookie': ['a=1', 'b=2'],
      }),
    ).toEqual({ host: 'a', 'set-cookie': ['a=1', 'b=2'] });
  });
});
