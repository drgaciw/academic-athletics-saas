import { NextResponse } from 'next/server';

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

interface ZoneConfig {
  name: string;
  url: string;
  basePath: string;
}

/**
 * Builds the health check URL for a zone without duplicating its basePath.
 */
export function buildZoneHealthUrl(baseUrl: string, basePath: string): string {
  const normalizedBase = baseUrl.trim().replace(/\/+$/, '');
  const trimmedPath = basePath.trim().replace(/^\/+|\/+$/g, '');
  const normalizedPath = trimmedPath ? `/${trimmedPath}` : '';

  if (normalizedPath && normalizedBase.endsWith(normalizedPath)) {
    return `${normalizedBase}/api/health`;
  }

  return `${normalizedBase}${normalizedPath}/api/health`;
}

/**
 * Health check endpoint for all zones
 * GET /api/health
 */
export async function GET() {
  const zones: ZoneConfig[] = [
    {
      name: 'student',
      url: process.env.STUDENT_PORTAL_URL?.trim() || 'http://localhost:3001',
      basePath: '/student',
    },
    {
      name: 'admin',
      url: process.env.ADMIN_PORTAL_URL?.trim() || 'http://localhost:3002',
      basePath: '/admin',
    },
  ];

  const docsUrl = process.env.DOCS_APP_URL?.trim();
  if (docsUrl) {
    zones.push({
      name: 'docs',
      url: docsUrl,
      basePath: '',
    });
  }

  const healthChecks = await Promise.all(
    zones.map(async (zone): Promise<ZoneHealth> => {
      const startTime = Date.now();

      try {
        const response = await fetch(buildZoneHealthUrl(zone.url, zone.basePath), {
          cache: 'no-store',
          signal: AbortSignal.timeout(3000),
          headers: {
            'User-Agent': 'AAH-Health-Check',
          },
        });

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
          error: error instanceof Error ? error.message : 'Unknown error',
        };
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

  return NextResponse.json(response, { status: statusCode });
}
