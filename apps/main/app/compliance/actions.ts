'use server';

import { auth } from '@clerk/nextjs/server';
import { prisma } from '@aah/database';
import { revalidatePath } from 'next/cache';

export async function acknowledgeRegulationChange(
  changeId: string,
  notes?: string
): Promise<{ ok: boolean; error?: string }> {
  const trimmedChangeId = changeId?.trim();
  if (!trimmedChangeId) {
    return { ok: false, error: 'Invalid change ID' };
  }

  const { userId } = await auth();
  if (!userId) {
    return { ok: false, error: 'Not signed in' };
  }

  try {
    const user = await prisma.user.findUnique({
      where: { clerkId: userId },
      select: { id: true, role: true },
    });

    if (!user || (user.role !== 'COMPLIANCE' && user.role !== 'ADMIN')) {
      return { ok: false, error: 'Forbidden' };
    }

    const change = await prisma.regulationChange.findUnique({
      where: { id: trimmedChangeId },
    });
    if (!change) {
      return { ok: false, error: 'Change not found' };
    }

    await prisma.regulationAcknowledgement.upsert({
      where: {
        changeId_userId: { changeId: trimmedChangeId, userId: user.id },
      },
      create: {
        changeId: trimmedChangeId,
        userId: user.id,
        notes: notes?.slice(0, 2000) ?? null,
      },
      update: {
        notes: notes?.slice(0, 2000) ?? null,
        acknowledgedAt: new Date(),
      },
    });

    revalidatePath('/compliance');
    revalidatePath(`/compliance/changes/${trimmedChangeId}`);
    return { ok: true };
  } catch (error) {
    console.error('Failed to save regulation acknowledgement:', error);
    return { ok: false, error: 'Failed to save acknowledgement' };
  }
}
