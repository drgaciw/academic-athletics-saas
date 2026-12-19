import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

interface ZoneHealth {
  zone: string;
  status: 'healthy' | 'unhealthy' | 'unreachable';
  responseTime?: number;
  error?: string;
}

interface HealthCheckResponse {
  zones: ZoneHealth[];
  overall: 'healthy' | 'degraded' | 'unhealthy';
  timestamp: string;
}

function sanitizeZoneError(error: unknown): string {
  const isTimeout =
    error instanceof Error &&
    (error.name === 'AbortError' || error.name === 'TimeoutError');

  if (process.env.NODE_ENV === 'production') {
    return isTimeout ? 'timeout' : 'unreachable';
  }

  return error instanceof Error ? error.message : 'Unknown error';
}

/**
 * Health check endpoint for all zones
 * GET /api/health
 */
export async function GET() {
  const zones = [
    { name: 'student', url: process.env.STUDENT_PORTAL_URL || 'http://localhost:3001', basePath: '/student' },
    { name: 'admin', url: process.env.ADMIN_PORTAL_URL || 'http://localhost:3002', basePath: '/admin' },
    ...(process.env.DOCS_APP_URL
      ? [{ name: 'docs', url: process.env.DOCS_APP_URL, basePath: '/docs' }]
      : []),
  ];

  const healthChecks = await Promise.all(
    zones.map(async (zone): Promise<ZoneHealth> => {
      const startTime = Date.now();
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000); // 5 second timeout

      try {
        const response = await fetch(`${zone.url}${zone.basePath}/api/health`, {
          signal: controller.signal,
          cache: 'no-store',
          headers: {
            'User-Agent': 'AAH-Health-Check',
          },
        });

        await response.body?.cancel?.().catch(() => {});
        const responseTime = Date.now() - startTime;

        return {
          zone: zone.name,
          status: response.ok ? 'healthy' : 'unhealthy',
          responseTime,
        };
      } catch (error) {
        const responseTime = Date.now() - startTime;

        return {
          zone: zone.name,
          status: 'unreachable',
          responseTime,
          error: sanitizeZoneError(error),
        };
      } finally {
        clearTimeout(timeoutId);
      }
    })
  );

  // Determine overall health
  const healthyCount = healthChecks.filter((check) => check.status === 'healthy').length;
  const totalCount = healthChecks.length;

  let overall: 'healthy' | 'degraded' | 'unhealthy';
  if (healthyCount === totalCount) {
    overall = 'healthy';
  } else if (healthyCount > 0) {
    overall = 'degraded';
  } else {
    overall = 'unhealthy';
  }

  const response: HealthCheckResponse = {
    zones: healthChecks,
    overall,
    timestamp: new Date().toISOString(),
  };

  const statusCode = overall === 'healthy' ? 200 : 503;

  return NextResponse.json(response, {
    status: statusCode,
    headers: {
      'Cache-Control': 'no-store, max-age=0',
    },
  });
}
