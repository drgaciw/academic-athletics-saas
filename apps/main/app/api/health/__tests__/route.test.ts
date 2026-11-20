import { GET, buildZoneHealthUrl } from '../route';

const ENV_KEYS = ['STUDENT_PORTAL_URL', 'ADMIN_PORTAL_URL', 'DOCS_APP_URL'] as const;

describe('buildZoneHealthUrl', () => {
  it('appends /api/health when basePath is empty', () => {
    expect(buildZoneHealthUrl('http://localhost:3003', '')).toBe('http://localhost:3003/api/health');
    expect(buildZoneHealthUrl('http://localhost:3003/', '')).toBe('http://localhost:3003/api/health');
  });

  it('strips trailing slashes and prepends basePath', () => {
    expect(buildZoneHealthUrl('http://localhost:3001/', '/student')).toBe(
      'http://localhost:3001/student/api/health'
    );
    expect(buildZoneHealthUrl('http://localhost:3002', '/admin')).toBe(
      'http://localhost:3002/admin/api/health'
    );
  });

  it('avoids doubling basePath when baseUrl already ends with basePath', () => {
    expect(buildZoneHealthUrl('http://localhost:3001/student/', '/student')).toBe(
      'http://localhost:3001/student/api/health'
    );
    expect(buildZoneHealthUrl('http://localhost:3002/admin', '/admin')).toBe(
      'http://localhost:3002/admin/api/health'
    );
    expect(buildZoneHealthUrl('http://localhost:3001/my-student', '/student')).toBe(
      'http://localhost:3001/my-student/student/api/health'
    );
  });
});

describe('GET /api/health', () => {
  const originalFetch = global.fetch;
  const originalEnv: Partial<Record<(typeof ENV_KEYS)[number], string>> = {};

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      originalEnv[key] = process.env[key];
      delete process.env[key];
    }
    jest.clearAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    for (const key of ENV_KEYS) {
      const value = originalEnv[key];
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  it('probes only student and admin zones when DOCS_APP_URL is unset and returns 200 healthy', async () => {
    const fetchMock = jest.fn().mockImplementation(async () => new Response(null, { status: 200 }));
    global.fetch = fetchMock as typeof global.fetch;

    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.overall).toBe('healthy');
    expect(typeof data.timestamp).toBe('string');
    expect(Number.isNaN(Date.parse(data.timestamp))).toBe(false);
    expect(data.zones).toHaveLength(2);
    expect(data.zones).toEqual([
      expect.objectContaining({ zone: 'student', status: 'healthy', responseTime: expect.any(Number) }),
      expect.objectContaining({ zone: 'admin', status: 'healthy', responseTime: expect.any(Number) }),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3001/student/api/health',
      expect.objectContaining({
        cache: 'no-store',
        signal: expect.any(AbortSignal),
        headers: { 'User-Agent': 'AAH-Health-Check' },
      })
    );
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3002/admin/api/health',
      expect.objectContaining({
        cache: 'no-store',
        signal: expect.any(AbortSignal),
        headers: { 'User-Agent': 'AAH-Health-Check' },
      })
    );

    const probedUrls = fetchMock.mock.calls.map(([url]) => String(url));
    expect(probedUrls.some((url) => url.includes('3003'))).toBe(false);
  });

  it('probes docs zone in addition to student and admin when DOCS_APP_URL is set', async () => {
    process.env.DOCS_APP_URL = 'http://localhost:3003';
    const fetchMock = jest.fn().mockImplementation(async () => new Response(null, { status: 200 }));
    global.fetch = fetchMock as typeof global.fetch;

    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.overall).toBe('healthy');
    expect(data.zones).toHaveLength(3);
    expect(data.zones).toEqual([
      expect.objectContaining({ zone: 'student', status: 'healthy' }),
      expect.objectContaining({ zone: 'admin', status: 'healthy' }),
      expect.objectContaining({ zone: 'docs', status: 'healthy' }),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3003/api/health',
      expect.objectContaining({
        cache: 'no-store',
        signal: expect.any(AbortSignal),
        headers: { 'User-Agent': 'AAH-Health-Check' },
      })
    );
  });

  it('does not probe docs zone when DOCS_APP_URL is empty or whitespace-only', async () => {
    process.env.DOCS_APP_URL = '   ';
    const fetchMock = jest.fn().mockImplementation(async () => new Response(null, { status: 200 }));
    global.fetch = fetchMock as typeof global.fetch;

    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.zones).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('respects custom STUDENT_PORTAL_URL and ADMIN_PORTAL_URL env vars without doubling basePath', async () => {
    process.env.STUDENT_PORTAL_URL = 'https://student.example.com/student/';
    process.env.ADMIN_PORTAL_URL = 'https://admin.example.com';

    const fetchMock = jest.fn().mockImplementation(async () => new Response(null, { status: 200 }));
    global.fetch = fetchMock as typeof global.fetch;

    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.overall).toBe('healthy');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://student.example.com/student/api/health',
      expect.objectContaining({ cache: 'no-store' })
    );
    expect(fetchMock).toHaveBeenCalledWith(
      'https://admin.example.com/admin/api/health',
      expect.objectContaining({ cache: 'no-store' })
    );
  });

  it('returns 503 and overall degraded when one zone returns HTTP 500 and another returns 200', async () => {
    const fetchMock = jest.fn().mockImplementation(async (url: string) => {
      if (url === 'http://localhost:3002/admin/api/health') {
        return new Response(null, { status: 500 });
      }
      if (url === 'http://localhost:3001/student/api/health') {
        return new Response(null, { status: 200 });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
    global.fetch = fetchMock as typeof global.fetch;

    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(503);
    expect(data.overall).toBe('degraded');
    expect(data.zones).toEqual([
      expect.objectContaining({ zone: 'student', status: 'healthy' }),
      expect.objectContaining({ zone: 'admin', status: 'unhealthy' }),
    ]);
  });

  it('returns 503 and overall degraded when one zone rejects and another returns 200', async () => {
    const fetchMock = jest.fn().mockImplementation(async (url: string) => {
      if (url === 'http://localhost:3002/admin/api/health') {
        throw new Error('ECONNREFUSED');
      }
      if (url === 'http://localhost:3001/student/api/health') {
        return new Response(null, { status: 200 });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
    global.fetch = fetchMock as typeof global.fetch;

    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(503);
    expect(data.overall).toBe('degraded');
    expect(data.zones).toEqual([
      expect.objectContaining({ zone: 'student', status: 'healthy' }),
      expect.objectContaining({ zone: 'admin', status: 'unreachable', error: 'ECONNREFUSED' }),
    ]);
  });

  it('returns 503 and overall unhealthy when all probed zones fail or reject', async () => {
    const fetchMock = jest.fn().mockImplementation(async (url: string) => {
      if (url === 'http://localhost:3001/student/api/health') {
        return new Response(null, { status: 500 });
      }
      if (url === 'http://localhost:3002/admin/api/health') {
        throw new Error('Network error');
      }
      throw new Error(`Unexpected URL: ${url}`);
    });
    global.fetch = fetchMock as typeof global.fetch;

    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(503);
    expect(data.overall).toBe('unhealthy');
    expect(data.zones).toEqual([
      expect.objectContaining({ zone: 'student', status: 'unhealthy' }),
      expect.objectContaining({ zone: 'admin', status: 'unreachable', error: 'Network error' }),
    ]);
  });
});
