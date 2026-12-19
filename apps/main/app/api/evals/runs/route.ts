import { NextResponse } from 'next/server';
import { prisma } from '@aah/database';
import type { EvalRunListItem } from '@/lib/types/evals';
import { requireEvalsAccess } from '../auth';

const REGRESSION_THRESHOLD_FRACTION = 0.05;

export async function GET() {
  try {
    const authError = await requireEvalsAccess();
    if (authError) return authError;

    const [runs, activeBaselines] = await Promise.all([
      prisma.evalRun.findMany({
        orderBy: { createdAt: 'desc' },
        include: {
          metrics: true,
        },
        take: 100,
      }),
      prisma.evalBaseline.findMany({
        where: { isActive: true },
        select: { id: true, runId: true, datasetId: true, isActive: true },
      }),
    ]);

    const baselineRunIds = [...new Set(activeBaselines.map((b) => b.runId))];
    const baselineMetricsByDataset = new Map<string, { accuracy: number; passRate: number }>();

    if (baselineRunIds.length > 0) {
      const baselineRuns = await prisma.evalRun.findMany({
        where: { id: { in: baselineRunIds } },
        select: {
          id: true,
          datasetId: true,
          metrics: { select: { accuracy: true, passRate: true } },
        },
      });
      for (const bRun of baselineRuns) {
        if (bRun.metrics) {
          baselineMetricsByDataset.set(bRun.datasetId, {
            accuracy: bRun.metrics.accuracy,
            passRate: bRun.metrics.passRate,
          });
        }
      }
    }

    const formattedRuns: EvalRunListItem[] = runs.map((run) => {
      const accuracy = run.metrics?.accuracy ?? 0;
      const passRate = run.metrics?.passRate ?? 0;
      const baseline = baselineMetricsByDataset.get(run.datasetId);

      let regressionCount = 0;
      if (baseline && run.status === 'completed' && run.metrics) {
        if (baseline.accuracy - accuracy > REGRESSION_THRESHOLD_FRACTION) regressionCount++;
        if (baseline.passRate - passRate > REGRESSION_THRESHOLD_FRACTION) regressionCount++;
      }

      return {
        id: run.id,
        datasetId: run.datasetId,
        datasetName: run.datasetName || 'Unknown Dataset',
        modelId: run.modelId,
        status: run.status as EvalRunListItem['status'],
        accuracy,
        passRate,
        totalTests: run.metrics?.totalTests ?? 0,
        totalCost: run.metrics?.totalCost ?? 0,
        avgLatency: run.metrics?.avgLatencyMs ?? 0,
        createdAt: run.createdAt.toISOString(),
        hasRegressions: regressionCount > 0,
        regressionCount,
      };
    });

    return NextResponse.json({ runs: formattedRuns });
  } catch (error) {
    console.error('Error fetching eval runs:', error);
    return NextResponse.json(
      { error: 'Failed to fetch eval runs' },
      { status: 500 }
    );
  }
}
