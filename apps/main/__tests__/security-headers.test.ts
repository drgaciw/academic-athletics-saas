import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

interface NextHeader {
  key: string;
  value: string;
}

interface NextHeaderRule {
  source: string;
  headers: NextHeader[];
}

interface NextConfigLike {
  poweredByHeader?: boolean;
  headers?: () => Promise<NextHeaderRule[]>;
}

function loadEsmNextConfig(configPath: string): NextConfigLike {
  const source = fs.readFileSync(configPath, 'utf8');
  const transformed = source.replace(/export\s+default\s+/, 'module.exports = ');
  const mod: { exports: NextConfigLike } = { exports: {} };
  const fn = vm.runInThisContext(
    `(function(module, exports, process) {\n${transformed}\n})`,
    { filename: configPath }
  );
  fn(mod, mod.exports, process);
  return mod.exports;
}

describe('Main app Next.js security headers & vercel.json', () => {
  const originalEnv = { ...process.env };
  const configPath = path.resolve(__dirname, '../next.config.js');

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('disables X-Powered-By header', () => {
    const config = loadEsmNextConfig(configPath);
    expect(config.poweredByHeader).toBe(false);
  });

  it('applies security headers and dev-compatible CSP in development', async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'development';
    const config = loadEsmNextConfig(configPath);
    expect(typeof config.headers).toBe('function');

    const rules = await config.headers!();
    const catchAll = rules.find((r) => r.source === '/(.*)');
    expect(catchAll).toBeDefined();

    const headerMap = new Map(catchAll!.headers.map((h) => [h.key, h.value]));
    expect(headerMap.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headerMap.get('X-Frame-Options')).toBe('DENY');
    expect(headerMap.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(headerMap.get('Permissions-Policy')).toBe(
      'camera=(), microphone=(), geolocation=(), interest-cohort=()'
    );
    expect(headerMap.has('Strict-Transport-Security')).toBe(false);

    const csp = headerMap.get('Content-Security-Policy') ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("'unsafe-eval'");
    expect(csp).toContain('http://localhost:* ws://localhost:*');
    expect(csp).toContain('https://*.clerk.accounts.dev');
    expect(csp).toContain('https://*.clerk.com');
    expect(csp).toContain('https://challenges.cloudflare.com');
    expect(csp).toContain('https://images.unsplash.com');
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain('upgrade-insecure-requests');
  });

  it('applies HSTS and strict production CSP in production', async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    const config = loadEsmNextConfig(configPath);
    const rules = await config.headers!();
    const catchAll = rules.find((r) => r.source === '/(.*)');
    expect(catchAll).toBeDefined();

    const headerMap = new Map(catchAll!.headers.map((h) => [h.key, h.value]));
    expect(headerMap.get('Strict-Transport-Security')).toBe(
      'max-age=63072000; includeSubDomains; preload'
    );

    const csp = headerMap.get('Content-Security-Policy') ?? '';
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).not.toContain('http://localhost:*');
    expect(csp).not.toContain('ws://localhost:*');
    expect(csp).toContain('upgrade-insecure-requests');
    expect(csp).toContain('https://*.clerk.accounts.dev');
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it.each([
    ['root vercel.json', path.resolve(__dirname, '../../../vercel.json')],
    ['apps/main/vercel.json', path.resolve(__dirname, '../vercel.json')],
  ])('%s removes invalid static wildcard CORS with credentials and sets Cache-Control: no-store, max-age=0 on /api/(.*)', (_label, filePath) => {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const apiRule = (parsed.headers ?? []).find((h: NextHeaderRule) => h.source === '/api/(.*)');
    expect(apiRule).toBeDefined();

    const headerMap = new Map(
      (apiRule.headers as NextHeader[]).map((h) => [h.key.toLowerCase(), h.value])
    );
    expect(headerMap.get('access-control-allow-origin')).toBeUndefined();
    expect(headerMap.get('access-control-allow-credentials')).toBeUndefined();
    expect(headerMap.get('cache-control')).toBe('no-store, max-age=0');
  });
});
