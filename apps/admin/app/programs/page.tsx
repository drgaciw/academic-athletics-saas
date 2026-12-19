import { requireAdminPageAccess } from '../../lib/admin-auth'
import { auth } from '@clerk/nextjs/server'
import { prisma } from '@aah/database'
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@aah/ui'
import { redirect } from 'next/navigation'
import {
  CancelSessionButton,
  StudyHallSessionForm,
  TutoringSessionForm,
} from '../../components/programs/ProgramsClient'

function formatPersonName(person: { firstName: string | null; lastName: string | null }): string {
  return [person.firstName, person.lastName].filter(Boolean).join(' ') || 'Unnamed'
}

async function getProgramData() {
  const [upcomingSessions, totalSessions, completedSessions, scheduledSessions, students, tutors] =
    await Promise.all([
      prisma.tutoringSession.findMany({
        where: {
          status: 'SCHEDULED',
          scheduledAt: {
            gte: new Date(),
          },
        },
        include: {
          student: {
            select: {
              firstName: true,
              lastName: true,
            },
          },
          tutor: {
            select: {
              firstName: true,
              lastName: true,
            },
          },
        },
        orderBy: { scheduledAt: 'asc' },
        take: 10,
      }),
      prisma.tutoringSession.count(),
      prisma.tutoringSession.count({ where: { status: 'COMPLETED' } }),
      prisma.tutoringSession.count({ where: { status: 'SCHEDULED' } }),
      prisma.user.findMany({
        where: { role: 'STUDENT' },
        select: { id: true, firstName: true, lastName: true },
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
        take: 100,
      }),
      prisma.tutor.findMany({
        where: { isActive: true },
        select: { id: true, firstName: true, lastName: true },
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
        take: 100,
      }),
    ])

  return {
    upcomingSessions,
    totalSessions,
    completedSessions,
    scheduledSessions,
    studentOptions: students.map((s) => ({ id: s.id, label: formatPersonName(s) })),
    tutorOptions: tutors.map((t) => ({ id: t.id, label: formatPersonName(t) })),
  }
}

export default async function ProgramsPage() {
  await requireAdminPageAccess()

  const { userId } = await auth()

  if (!userId) {
    redirect('/sign-in')
  }

  const programData = await getProgramData()

  return (
    <div className="container mx-auto p-6">
      <h1 className="text-3xl font-bold mb-6">Program Management</h1>

      <div className="grid gap-6 md:grid-cols-3 mb-6">
        <Card>
          <CardHeader>
            <CardTitle>Total Sessions</CardTitle>
            <CardDescription>All time</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">{programData.totalSessions}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Completed</CardTitle>
            <CardDescription>Finished sessions</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold text-green-600">{programData.completedSessions}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Scheduled</CardTitle>
            <CardDescription>Upcoming sessions</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold text-blue-600">{programData.scheduledSessions}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Upcoming Sessions</CardTitle>
          <CardDescription>Next 10 scheduled sessions</CardDescription>
        </CardHeader>
        <CardContent>
          {programData.upcomingSessions.length > 0 ? (
            <div className="space-y-4">
              {programData.upcomingSessions.map((session) => (
                <div
                  key={session.id}
                  className="flex items-center justify-between p-4 border rounded-lg"
                >
                  <div>
                    <p className="font-semibold">{session.subject}</p>
                    <p className="text-sm text-gray-600">
                      Student: {formatPersonName(session.student)}
                    </p>
                    <p className="text-sm text-gray-600">
                      Tutor: {formatPersonName(session.tutor)}
                    </p>
                    <p className="text-sm text-gray-500">
                      {new Date(session.scheduledAt).toISOString().replace('T', ' ').slice(0, 16)} UTC
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <CancelSessionButton sessionId={session.id} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-gray-500">No upcoming sessions</p>
          )}
        </CardContent>
      </Card>

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Tutoring Management</CardTitle>
            <CardDescription>Manage tutoring sessions and tutors</CardDescription>
          </CardHeader>
          <CardContent>
            <TutoringSessionForm
              students={programData.studentOptions}
              tutors={programData.tutorOptions}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Study Hall Management</CardTitle>
            <CardDescription>Manage study hall schedules and attendance</CardDescription>
          </CardHeader>
          <CardContent>
            <StudyHallSessionForm students={programData.studentOptions} />
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
