import { requireAdminPageAccess } from '../../lib/admin-auth';
import { auth } from '@clerk/nextjs/server';
import { prisma } from '@aah/database';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from '@aah/ui';
import Link from 'next/link';
import { redirect } from 'next/navigation';

type StudentComplianceSnapshot = {
  studentProfile: {
    gpa: number | null;
    eligibilityStatus: string;
    complianceRecords: Array<{
      isEligible: boolean;
      cumulativeGpa: number;
    }>;
  } | null;
};

function classifyStudentCompliance(
  student: StudentComplianceSnapshot
): 'eligible' | 'at_risk' | 'pending' {
  const profile = student.studentProfile;
  if (!profile) {
    return 'pending';
  }

  const latestRecord = profile.complianceRecords[0];
  if (latestRecord) {
    if (!latestRecord.isEligible || latestRecord.cumulativeGpa < 2.5) {
      return 'at_risk';
    }
    return 'eligible';
  }

  if (
    profile.eligibilityStatus === 'INELIGIBLE' ||
    (profile.gpa !== null && profile.gpa < 2.5)
  ) {
    return 'at_risk';
  }

  if (profile.eligibilityStatus === 'ELIGIBLE') {
    return 'eligible';
  }

  return 'pending';
}

async function getAdminAnalytics() {
  const students = await prisma.user.findMany({
    where: { role: 'STUDENT' },
    select: {
      id: true,
      studentProfile: {
        select: {
          gpa: true,
          eligibilityStatus: true,
          complianceRecords: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: {
              isEligible: true,
              cumulativeGpa: true,
            },
          },
        },
      },
    },
  });

  const totalStudents = students.length;
  let eligibleStudents = 0;
  let atRiskStudents = 0;

  for (const student of students) {
    const classification = classifyStudentCompliance(student);
    if (classification === 'eligible') {
      eligibleStudents += 1;
    } else if (classification === 'at_risk') {
      atRiskStudents += 1;
    }
  }

  const upcomingSessions = await prisma.tutoringSession.count({
    where: {
      scheduledAt: {
        gte: new Date(),
      },
    },
  });

  const eligibilityRate =
    totalStudents > 0
      ? ((eligibleStudents / totalStudents) * 100).toFixed(1)
      : '0.0';

  return {
    totalStudents,
    eligibleStudents,
    atRiskStudents,
    upcomingSessions,
    eligibilityRate,
  };
}

export default async function AdminDashboardPage() {
  await requireAdminPageAccess();

  const { userId } = await auth();

  if (!userId) {
    redirect('/sign-in');
  }

  const analytics = await getAdminAnalytics();

  return (
    <div className="container mx-auto p-6">
      <h1 className="text-3xl font-bold mb-6">Admin Dashboard</h1>

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
        {/* Total Students Card */}
        <Card>
          <CardHeader>
            <CardTitle>Total Students</CardTitle>
            <CardDescription>Active student-athletes</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-4xl font-bold">{analytics.totalStudents}</p>
          </CardContent>
        </Card>

        {/* Eligibility Rate Card */}
        <Card>
          <CardHeader>
            <CardTitle>Eligibility Rate</CardTitle>
            <CardDescription>NCAA compliance</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-4xl font-bold text-green-600">
              {analytics.eligibilityRate}%
            </p>
          </CardContent>
        </Card>

        {/* At-Risk Students Card */}
        <Card>
          <CardHeader>
            <CardTitle>At-Risk Students</CardTitle>
            <CardDescription>GPA below 2.5 or ineligible</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-4xl font-bold text-orange-600">
              {analytics.atRiskStudents}
            </p>
          </CardContent>
        </Card>

        {/* Upcoming Sessions Card */}
        <Card>
          <CardHeader>
            <CardTitle>Upcoming Sessions</CardTitle>
            <CardDescription>Scheduled support</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-4xl font-bold">{analytics.upcomingSessions}</p>
          </CardContent>
        </Card>
      </div>

      <div className="mt-6">
        <Card>
          <CardHeader>
            <CardTitle>Quick Actions</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid gap-4 md:grid-cols-3">
              <Link
                href="/students"
                className="p-4 border rounded-lg hover:bg-gray-50 transition-colors"
              >
                <h3 className="font-semibold mb-2">Manage Students</h3>
                <p className="text-sm text-gray-600">
                  View and manage student records
                </p>
              </Link>
              <Link
                href="/programs"
                className="p-4 border rounded-lg hover:bg-gray-50 transition-colors"
              >
                <h3 className="font-semibold mb-2">Manage Programs</h3>
                <p className="text-sm text-gray-600">
                  Tutoring and study hall management
                </p>
              </Link>
              <Link
                href="/students/new"
                className="p-4 border rounded-lg hover:bg-gray-50 transition-colors"
              >
                <h3 className="font-semibold mb-2">Add Student</h3>
                <p className="text-sm text-gray-600">
                  Create a new student-athlete profile
                </p>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
