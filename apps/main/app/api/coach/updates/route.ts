import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@aah/database';
import { NO_STORE_HEADERS, requireCoachApiAccess } from '../auth';

const VALID_SEVERITIES = new Set(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
const VALID_SOURCE_TYPES = new Set(['FEDERAL', 'STATE_OK', 'NCAA', 'SUMMIT_LEAGUE']);

export async function GET(request: NextRequest) {
  const access = await requireCoachApiAccess();
  if (!access.ok) return access.response;

  try {
    const { searchParams } = new URL(request.url);
    const severityParam = searchParams.get('severity')?.trim().toUpperCase();
    const sourceTypeParam = searchParams.get('sourceType')?.trim().toUpperCase();
    const limitParam = searchParams.get('limit');
    const parsedLimit = limitParam ? Number.parseInt(limitParam, 10) : 50;
    const take = Number.isFinite(parsedLimit)
      ? Math.min(100, Math.max(1, parsedLimit))
      : 50;

    const where: Record<string, unknown> = { coachVisible: true };
    if (severityParam && VALID_SEVERITIES.has(severityParam)) {
      where.severity = severityParam;
    }
    if (sourceTypeParam && VALID_SOURCE_TYPES.has(sourceTypeParam)) {
      where.source = { sourceType: sourceTypeParam };
    }

    const rows = await prisma.regulationChange.findMany({
      where,
      orderBy: { detectedAt: 'desc' },
      take,
      include: {
        source: { select: { name: true, sourceType: true } },
      },
    });

    const updates = rows.map((row) => ({
      id: row.id,
      title: row.title,
      summary: row.summary,
      severity: row.severity,
      sourceType: row.source.sourceType,
      sourceName: row.source.name,
      evidenceUrl: row.evidenceUrl,
      detectedAt: row.detectedAt.toISOString(),
    }));

    return NextResponse.json({ updates }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('Error loading coach regulation updates:', error);
    return NextResponse.json(
      { error: { code: 'INTERNAL_ERROR', message: 'Failed to load regulation updates' } },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
