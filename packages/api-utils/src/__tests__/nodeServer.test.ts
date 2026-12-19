import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Hono } from 'hono';
import { startNodeServer } from '../utils/nodeServer';

function getPort(server: http.Server): number {
  const addr = server.address() as AddressInfo;
  return addr.port;
}

function rawRequest(options: {
  port: number;
  method?: string;
  path?: string;
  headers?: Record<string, string>;
  body?: string | Buffer;
}): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: options.port,
        method: options.method || 'GET',
        path: options.path || '/',
        headers: options.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        res.on('end', () => {
          resolve({
            status: res.statusCode || 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );
    req.on('error', reject);
    if (options.body !== undefined) {
      req.write(options.body);
    }
    req.end();
  });
}

describe('startNodeServer', () => {
  const servers: http.Server[] = [];
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(async () => {
    process.env.NODE_ENV = originalNodeEnv;
    while (servers.length > 0) {
      const srv = servers.pop()!;
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });

  function startTestServer(
    handler: (req: Request) => Response | Promise<Response>,
    options: Parameters<typeof startNodeServer>[2] = {}
  ): Promise<http.Server> {
    return new Promise((resolve) => {
      const server = startNodeServer(handler, 0, { forceStart: true, hostname: '127.0.0.1', ...options })!;
      servers.push(server);
      if (server.listening) {
        resolve(server);
      } else {
        server.once('listening', () => resolve(server));
      }
    });
  }

  it('applies default and configurable HTTP timeouts on the Node server', async () => {
    const defaultSrv = await startTestServer(() => new Response('ok'));
    expect(defaultSrv.headersTimeout).toBe(15_000);
    expect(defaultSrv.requestTimeout).toBe(30_000);
    expect(defaultSrv.keepAliveTimeout).toBe(5_000);

    const customSrv = await startTestServer(() => new Response('ok'), {
      headersTimeout: 5_000,
      requestTimeout: 10_000,
      keepAliveTimeout: 2_000,
    });
    expect(customSrv.headersTimeout).toBe(5_000);
    expect(customSrv.requestTimeout).toBe(10_000);
    expect(customSrv.keepAliveTimeout).toBe(2_000);
  });

  it('rejects oversized bodies with 413 PAYLOAD_TOO_LARGE via Content-Length and streaming limit', async () => {
    let handlerCalled = false;
    const server = await startTestServer(
      async (req) => {
        handlerCalled = true;
        return new Response(await req.text());
      },
      { maxBodyBytes: 64 }
    );
    const port = getPort(server);

    // 1. Oversized Content-Length
    const res1 = await rawRequest({
      port,
      method: 'POST',
      path: '/upload',
      headers: { 'Content-Type': 'application/json' },
      body: 'x'.repeat(128),
    });
    expect(res1.status).toBe(413);
    expect(JSON.parse(res1.body).error.code).toBe('PAYLOAD_TOO_LARGE');
    expect(handlerCalled).toBe(false);

    // 2. Chunked transfer encoding exceeding maxBodyBytes without Content-Length
    const res2 = await new Promise<{ status: number; body: string }>((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port,
          method: 'POST',
          path: '/upload-chunked',
          headers: { 'Transfer-Encoding': 'chunked' },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c) => chunks.push(Buffer.from(c)));
          res.on('end', () =>
            resolve({ status: res.statusCode || 0, body: Buffer.concat(chunks).toString('utf8') })
          );
        }
      );
      req.on('error', reject);
      req.write('a'.repeat(40));
      req.write('b'.repeat(40));
      req.end();
    });

    expect(res2.status).toBe(413);
    expect(JSON.parse(res2.body).error.code).toBe('PAYLOAD_TOO_LARGE');
    expect(handlerCalled).toBe(false);
  });

  it('streams SSE / ReadableStream incrementally and cancels reader on client disconnect', async () => {
    let canceled = false;
    let pushNext: (() => void) | undefined;

    const server = await startTestServer(() => {
      let count = 0;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          const encoder = new TextEncoder();
          controller.enqueue(encoder.encode('data: chunk-1\n\n'));
          pushNext = () => {
            count += 1;
            try {
              controller.enqueue(encoder.encode(`data: chunk-${count + 1}\n\n`));
            } catch {
              // ignore if already closed
            }
          };
        },
        cancel() {
          canceled = true;
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' },
      });
    });

    const port = getPort(server);

    const firstChunk = await new Promise<string>((resolve, reject) => {
      const req = http.get(`http://127.0.0.1:${port}/sse`, (res) => {
        res.once('data', (chunk) => {
          const text = chunk.toString('utf8');
          req.destroy();
          resolve(text);
        });
      });
      req.on('error', (err: NodeJS.ErrnoException) => {
        if (err.code !== 'ECONNRESET') reject(err);
      });
    });

    expect(firstChunk).toContain('data: chunk-1');

    // Allow close event to propagate and cancel the reader
    await new Promise((r) => setTimeout(r, 50));
    pushNext?.();
    await new Promise((r) => setTimeout(r, 50));
    expect(canceled).toBe(true);
  });

  it('preserves multiple Set-Cookie headers', async () => {
    const app = new Hono();
    app.get('/cookies', (c) => {
      c.header('Set-Cookie', 'a=1; Path=/; HttpOnly', { append: true });
      c.header('Set-Cookie', 'b=2; Path=/; Secure', { append: true });
      return c.text('ok');
    });

    const server = await startTestServer(app.fetch);
    const res = await rawRequest({ port: getPort(server), path: '/cookies' });

    expect(res.status).toBe(200);
    expect(Array.isArray(res.headers['set-cookie'])).toBe(true);
    expect(res.headers['set-cookie']).toHaveLength(2);
    expect(res.headers['set-cookie']).toContain('a=1; Path=/; HttpOnly');
    expect(res.headers['set-cookie']).toContain('b=2; Path=/; Secure');
  });

  it('returns 400 on malformed Host header', async () => {
    const server = await startTestServer(() => new Response('ok'));
    const res = await rawRequest({
      port: getPort(server),
      path: '/',
      headers: { Host: 'evil.com/injected@host' },
    });

    expect(res.status).toBe(400);
    expect(JSON.parse(res.body).error.code).toBe('BAD_REQUEST');
  });

  it('sanitizes 500 error message in production', async () => {
    process.env.NODE_ENV = 'production';
    const server = await startTestServer(() => {
      throw new Error('secret-db-password-leak');
    });

    const res = await rawRequest({ port: getPort(server), path: '/fail' });
    expect(res.status).toBe(500);
    const parsed = JSON.parse(res.body);
    expect(parsed.error.message).not.toContain('secret-db-password-leak');
    expect(parsed.error.code).toBe('INTERNAL_SERVER_ERROR');
  });

  it('does not append JSON error payload when an error occurs after headersSent', async () => {
    const server = await startTestServer(() => {
      let pulls = 0;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          pulls += 1;
          if (pulls === 1) {
            controller.enqueue(new TextEncoder().encode('partial-body'));
          } else {
            controller.error(new Error('mid-stream failure'));
          }
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/plain' },
      });
    });

    const res = await rawRequest({ port: getPort(server), path: '/stream-err' });
    expect(res.status).toBe(200);
    expect(res.body).toContain('partial-body');
    expect(res.body).not.toContain('INTERNAL_SERVER_ERROR');
  });
});
