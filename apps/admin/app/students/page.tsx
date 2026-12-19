import { requireAdminPageAccess } from '../../lib/admin-auth';
import { auth } from '@clerk/nextjs/server';
import { prisma } from '@aah/database';
import { Card, CardHeader, CardTitle, CardContent } from '@aah/ui';
import Link from 'next/link';
import { redirect } from 'next/navigation';

async function getStudents() {
  const students = await prisma.user.findMany({
    where: { role: 'STUDENT' },
    include: {
      studentProfile: {
        include: {
          complianceRecords: {
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
      },
    },
    orderBy: { lastName: 'asc' },
  });

  return students;
}

function getStatusBadge(
  latestCompliance: { isEligible: boolean } | undefined,
  profileStatus: string | undefined
): { label: string; className: string } {
  if (latestCompliance !== undefined) {
    return latestCompliance.isEligible
      ? { label: 'Eligible', className: 'bg-green-100 text-green-800' }
      : { label: 'Ineligible', className: 'bg-red-100 text-red-800' };
  }

  switch (profileStatus) {
    case 'ELIGIBLE':
      return { label: 'Eligible', className: 'bg-green-100 text-green-800' };
    case 'INELIGIBLE':
      return { label: 'Ineligible', className: 'bg-red-100 text-red-800' };
    case 'CONDITIONAL':
      return { label: 'Conditional', className: 'bg-yellow-100 text-yellow-800' };
    default:
      return { label: 'Pending Review', className: 'bg-orange-100 text-orange-800' };
  }
}

export default async function StudentsPage() {
  await requireAdminPageAccess();

  const { userId } = await auth();

  if (!userId) {
    redirect('/sign-in');
  }

  const students = await getStudents();

  return (
    <div className="container mx-auto p-6">
      <div className="mb-6 flex items-center justify-between gap-4">
        <h1 className="text-3xl font-bold">Student Management</h1>
        <Link
          href="/students/new"
          className="inline-flex items-center rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          Add Student
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>All Students ({students.length})</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b">
                  <th className="text-left p-3">Name</th>
                  <th className="text-left p-3">Email</th>
                  <th className="text-left p-3">GPA</th>
                  <th className="text-left p-3">Credits</th>
                  <th className="text-left p-3">Status</th>
                  <th className="text-left p-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {students.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-sm text-gray-500">
                      No students found. Add a student to get started.
                    </td>
                  </tr>
                ) : (
                  students.map((student) => {
                    const latestCompliance = student.studentProfile?.complianceRecords[0];
                    const gpa =
                      latestCompliance?.cumulativeGpa ?? student.studentProfile?.gpa;
                    const credits =
                      latestCompliance?.creditHours ??
                      student.studentProfile?.creditHours ??
                      0;
                    const statusBadge = getStatusBadge(
                      latestCompliance,
                      student.studentProfile?.eligibilityStatus
                    );

                    return (
                      <tr key={student.id} className="border-b hover:bg-gray-50">
                        <td className="p-3">
                          {student.firstName} {student.lastName}
                        </td>
                        <td className="p-3 text-sm text-gray-600">{student.email}</td>
                        <td className="p-3">
                          {gpa !== null && gpa !== undefined ? gpa.toFixed(2) : 'N/A'}
                        </td>
                        <td className="p-3">{credits}</td>
                        <td className="p-3">
                          <span
                            className={`px-2 py-1 rounded text-sm ${statusBadge.className}`}
                          >
                            {statusBadge.label}
                          </span>
                        </td>
                        <td className="p-3">
                          <Link
                            href={`/students/${student.id}`}
                            className="text-blue-600 hover:underline text-sm"
                          >
                            View Details
                          </Link>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
