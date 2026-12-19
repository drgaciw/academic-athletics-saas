describe('Student app Next.js security headers', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.resetModules();
  });

  it('disables X-Powered-By header', () => {
    const config = jest.requireActual('../next.config.js');
    expect(config.poweredByHeader).toBe(false);
  });

  it('applies security headers and dev-compatible CSP in development', async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'development';
    const config = jest.requireActual('../next.config.js');
    expect(typeof config.headers).toBe('function');

    const rules = await config.headers();
    const catchAll = rules.find((r: { source: string }) => r.source === '/(.*)');
    expect(catchAll).toBeDefined();

    const headerMap = new Map<string, string>(
      catchAll.headers.map((h: { key: string; value: string }) => [h.key, h.value])
    );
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
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain('upgrade-insecure-requests');
  });

  it('applies HSTS and strict production CSP in production', async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    const config = jest.requireActual('../next.config.js');
    const rules = await config.headers();
    const catchAll = rules.find((r: { source: string }) => r.source === '/(.*)');
    expect(catchAll).toBeDefined();

    const headerMap = new Map<string, string>(
      catchAll.headers.map((h: { key: string; value: string }) => [h.key, h.value])
    );
    expect(headerMap.get('Strict-Transport-Security')).toBe(
      'max-age=63072000; includeSubDomains; preload'
    );

    const csp = headerMap.get('Content-Security-Policy') ?? '';
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).not.toContain('http://localhost:*');
    expect(csp).toContain('upgrade-insecure-requests');
  });
});
