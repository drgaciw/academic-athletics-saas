import { redirect } from 'next/navigation';
import { auth } from '@clerk/nextjs/server';
import { prisma } from '@aah/database';
import { getCoachDashboardData } from '@/lib/coach/queries';
import {
  CoachDashboardClient,
  type RegulationDigestItem,
} from './coach-dashboard-client';

export default async function CoachDashboardPage() {
  const { userId } = await auth();
  if (!userId) {
    redirect('/sign-in');
  }

  const dashboardData = await getCoachDashboardData(userId);
  if (!dashboardData) {
    redirect('/');
  }

  const rows = await prisma.regulationChange.findMany({
    where: { coachVisible: true },
    orderBy: { detectedAt: 'desc' },
    take: 5,
    include: {
      source: { select: { sourceType: true } },
    },
  });

  const regulationDigest: RegulationDigestItem[] = rows.map((r) => ({
    id: r.id,
    title: r.title,
    summary: r.summary,
    detectedAt: r.detectedAt.toISOString(),
    severity: r.severity,
    sourceType: r.source.sourceType,
  }));

  return (
    <CoachDashboardClient
      data={dashboardData}
      regulationDigest={regulationDigest}
    />
  );
}
