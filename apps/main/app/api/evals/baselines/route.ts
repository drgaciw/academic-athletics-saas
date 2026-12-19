import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@aah/database';
import type { BaselineListItem } from '@/lib/types/evals';
import { requireEvalsAccess } from '../auth';

const createBaselineSchema = z.object({
  name: z.string().trim().min(3, 'Name must be at least 3 characters').max(120),
  description: z.string().trim().max(500).optional(),
  runId: z.string().trim().min(1, 'Run ID is required'),
  isActive: z.boolean().optional().default(true),
});

export async function GET() {
  try {
    const authError = await requireEvalsAccess();
    if (authError) return authError;

    const baselines = await prisma.evalBaseline.findMany({
      orderBy: { createdAt: 'desc' },
    });

    const runIds = [...new Set(baselines.map((b) => b.runId))];
    const runs =
      runIds.length > 0
        ? await prisma.evalRun.findMany({
            where: { id: { in: runIds } },
            select: {
              id: true,
              datasetName: true,
              metrics: { select: { accuracy: true, passRate: true } },
            },
          })
        : [];
    const runMap = new Map(runs.map((r) => [r.id, r]));

    const formatted: BaselineListItem[] = baselines.map((b) => {
      const run = runMap.get(b.runId);
      return {
        id: b.id,
        name: b.name,
        description: b.description ?? '',
        runId: b.runId,
        datasetId: b.datasetId,
        datasetName: run?.datasetName || 'Unknown Dataset',
        accuracy: run?.metrics?.accuracy ?? 0,
        passRate: run?.metrics?.passRate ?? 0,
        isActive: b.isActive,
        createdAt: b.createdAt.toISOString(),
      };
    });

    return NextResponse.json({ baselines: formatted });
  } catch (error) {
    console.error('Error fetching baselines:', error);
    return NextResponse.json(
      { error: 'Failed to fetch baselines' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const authError = await requireEvalsAccess();
    if (authError) return authError;

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const parsed = createBaselineSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid baseline payload' },
        { status: 400 }
      );
    }

    const run = await prisma.evalRun.findUnique({
      where: { id: parsed.data.runId },
      select: {
        id: true,
        datasetId: true,
        datasetName: true,
        modelId: true,
        metrics: { select: { accuracy: true, passRate: true } },
      },
    });
    if (!run) {
      return NextResponse.json({ error: 'Referenced eval run not found' }, { status: 404 });
    }

    const created = await prisma.evalBaseline.create({
      data: {
        name: parsed.data.name,
        description: parsed.data.description ?? '',
        runId: run.id,
        datasetId: run.datasetId,
        modelId: run.modelId,
        isActive: parsed.data.isActive,
      },
    });

    const baseline: BaselineListItem = {
      id: created.id,
      name: created.name,
      description: created.description ?? '',
      runId: created.runId,
      datasetId: created.datasetId,
      datasetName: run.datasetName || 'Unknown Dataset',
      accuracy: run.metrics?.accuracy ?? 0,
      passRate: run.metrics?.passRate ?? 0,
      isActive: created.isActive,
      createdAt: created.createdAt.toISOString(),
    };

    return NextResponse.json({ baseline }, { status: 201 });
  } catch (error) {
    console.error('Error creating baseline:', error);
    return NextResponse.json(
      { error: 'Failed to create baseline' },
      { status: 500 }
    );
  }
}
