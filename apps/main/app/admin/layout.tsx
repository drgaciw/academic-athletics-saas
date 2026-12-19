import { redirect } from 'next/navigation';
import { auth } from '@clerk/nextjs/server';
import { prisma } from '@aah/database';
import { AdminShell } from './admin-shell';

const ALLOWED_ADMIN_ROLES = new Set(['ADMIN', 'STAFF', 'COMPLIANCE']);

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { userId } = await auth();
  if (!userId) {
    redirect('/sign-in');
  }

  const user = await prisma.user.findUnique({
    where: { clerkId: userId },
    select: { role: true },
  });

  if (!user || !ALLOWED_ADMIN_ROLES.has(user.role)) {
    redirect('/');
  }

  return <AdminShell>{children}</AdminShell>;
}
