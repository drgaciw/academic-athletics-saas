import Link from 'next/link';
import { prisma } from '@aah/database';
import { StatCard, Card, CardHeader, CardTitle, CardContent } from '@aah/ui';
import { Users, AlertTriangle, CheckCircle, UserCog } from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function AdminDashboardPage() {
  const [totalStudents, activeAlerts, eligibleStudents, totalCoaches, recentAlerts] =
    await Promise.all([
      prisma.studentProfile.count(),
      prisma.alert.count({ where: { status: { in: ['ACTIVE', 'ACKNOWLEDGED'] } } }),
      prisma.complianceRecord.findMany({
        where: { isEligible: true },
        distinct: ['studentId'],
        select: { studentId: true },
      }),
      prisma.coachProfile.count(),
      prisma.alert.findMany({
        where: { status: { in: ['ACTIVE', 'ACKNOWLEDGED'] } },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: { id: true, title: true, severity: true, createdAt: true },
      }),
    ]);

  const eligibilityRate =
    totalStudents > 0 ? ((eligibleStudents.length / totalStudents) * 100).toFixed(1) : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>
        <p className="text-muted-foreground">
          Live overview of student-athlete academic performance, compliance, and coaching staff
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Total Students"
          value={totalStudents}
          description="Registered student-athletes"
          icon={<Users className="h-4 w-4" />}
        />
        <StatCard
          title="Unresolved Alerts"
          value={activeAlerts}
          description="Active or acknowledged"
          icon={<AlertTriangle className="h-4 w-4" />}
        />
        <StatCard
          title="Eligible Rate"
          value={eligibilityRate !== null ? `${eligibilityRate}%` : 'N/A'}
          description="Students with eligible compliance record"
          icon={<CheckCircle className="h-4 w-4" />}
        />
        <StatCard
          title="Coaches"
          value={totalCoaches}
          description="Active coach profiles"
          icon={<UserCog className="h-4 w-4" />}
        />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Recent Unresolved Alerts</CardTitle>
          </CardHeader>
          <CardContent>
            {recentAlerts.length === 0 ? (
              <p className="text-sm text-muted-foreground">No unresolved alerts right now.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {recentAlerts.map((alert) => (
                  <li key={alert.id} className="flex items-center justify-between border-b pb-2 last:border-b-0">
                    <span>{alert.title}</span>
                    <span className="text-xs font-medium text-muted-foreground">{alert.severity}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Quick Actions</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <a href="/admin/students" className="text-blue-600 hover:underline">
              Manage Student-Athletes
            </a>
            <a href="/admin/students/new" className="text-blue-600 hover:underline">
              Add New Student-Athlete
            </a>
            <Link href="/admin/coaches" className="text-blue-600 hover:underline">
              View Coaching Staff Directory
            </Link>
            <Link href="/admin/evals" className="text-blue-600 hover:underline">
              Inspect AI Evaluation Runs
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
