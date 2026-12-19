import { NextResponse } from 'next/server';
import { prisma } from '@aah/database';
import type { TrendDataPoint } from '@/lib/types/evals';
import { toPercent } from '@/lib/evals/format';
import { requireEvalsAccess } from '../auth';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const authError = await requireEvalsAccess();
    if (authError) return authError;
    const { searchParams } = new URL(request.url);
    const datasetId = searchParams.get('datasetId');
    const parsedDays = parseInt(searchParams.get('days') || '30', 10);
    const days = Number.isFinite(parsedDays) ? Math.min(365, Math.max(1, parsedDays)) : 30;

    const since = new Date();
    since.setDate(since.getDate() - days);

    const runs = await prisma.evalRun.findMany({
      where: {
        status: 'completed',
        createdAt: { gte: since },
        ...(datasetId ? { datasetId } : {}),
      },
      include: { metrics: true },
      orderBy: { createdAt: 'asc' },
    });

    const buckets = new Map<
      string,
      { accSum: number; passSum: number; latSum: number; costSum: number; count: number }
    >();

    for (const run of runs) {
      if (!run.metrics) continue;
      const dateKey = run.createdAt.toISOString().split('T')[0];
      const existing = buckets.get(dateKey) ?? {
        accSum: 0,
        passSum: 0,
        latSum: 0,
        costSum: 0,
        count: 0,
      };
      existing.accSum += toPercent(run.metrics.accuracy);
      existing.passSum += toPercent(run.metrics.passRate);
      existing.latSum += run.metrics.avgLatencyMs;
      existing.costSum += run.metrics.totalCost;
      existing.count += 1;
      buckets.set(dateKey, existing);
    }

    const trends: TrendDataPoint[] = Array.from(buckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, agg]) => ({
        date,
        accuracy: agg.accSum / agg.count,
        passRate: agg.passSum / agg.count,
        avgLatency: agg.latSum / agg.count,
        cost: agg.costSum,
      }));

    return NextResponse.json({ trends });
  } catch (error) {
    console.error('Error fetching trends:', error);
    return NextResponse.json(
      { error: 'Failed to fetch trends' },
      { status: 500 }
    );
  }
}
