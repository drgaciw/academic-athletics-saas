import { NextResponse } from 'next/server';
import { prisma } from '@aah/database';
import type { EvalRunDetailsReport, EvalRunDetailsResult } from '@/lib/types/evals';
import { requireEvalsAccess } from '../../auth';

export async function GET(
  _request: Request,
  props: { params: Promise<{ runId: string }> }
) {
  const authError = await requireEvalsAccess();
  if (authError) return authError;
  const params = await props.params;
  try {
    const { runId } = params;

    const run = await prisma.evalRun.findUnique({
      where: { id: runId },
      include: { results: true, metrics: true },
    });

    if (!run) {
      return NextResponse.json({ error: 'Evaluation run not found' }, { status: 404 });
    }

    const report: EvalRunDetailsReport = {
      id: run.id,
      metrics: {
        totalTests: run.metrics?.totalTests ?? run.results.length,
        passedTests:
          run.metrics?.passedTests ?? run.results.filter((r) => r.passed).length,
        failedTests:
          run.metrics?.failedTests ?? run.results.filter((r) => !r.passed).length,
        passRate: run.metrics?.passRate ?? 0,
        totalCost: run.metrics?.totalCost ?? 0,
        categoryBreakdown: (run.metrics?.categoryBreakdown ??
          {}) as unknown as EvalRunDetailsReport['metrics']['categoryBreakdown'],
      },
    };

    const results: EvalRunDetailsResult[] = run.results.map((r) => ({
      testCaseId: r.testCaseId,
      input: r.input,
      expected: r.expected,
      actual: r.actual,
      score: {
        passed: r.passed,
        score: r.score,
      },
      metadata: {
        modelId: run.modelId,
        latency: r.latencyMs,
        cost: r.cost,
        timestamp: r.createdAt,
      },
    }));

    return NextResponse.json({ report, results });
  } catch (error) {
    console.error('Error fetching eval run:', error);
    return NextResponse.json({ error: 'Failed to fetch eval run' }, { status: 500 });
  }
}
