import { auth } from '@clerk/nextjs/server';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@aah/ui';
import { ArrowLeft, Mail } from 'lucide-react';
import { getCoachStudentDetail, normalizeCoachStatus } from '@/lib/coach/queries';

function eligibilityBadgeVariant(
  status: string
): 'eligible' | 'at-risk' | 'pending-review' | 'ineligible' {
  const normalized = normalizeCoachStatus(status);
  if (normalized === 'ELIGIBLE') return 'eligible';
  if (normalized === 'AT_RISK') return 'at-risk';
  if (normalized === 'PENDING' || normalized === 'PENDING_REVIEW') return 'pending-review';
  return 'ineligible';
}

function alertSeverityVariant(
  severity: string
): 'destructive' | 'error' | 'warning' | 'secondary' {
  const upper = severity.trim().toUpperCase();
  if (upper === 'CRITICAL') return 'destructive';
  if (upper === 'HIGH') return 'error';
  if (upper === 'MEDIUM') return 'warning';
  return 'secondary';
}

export default async function CoachStudentDetailPage(props: {
  params: Promise<{ studentId: string }>;
}) {
  const { userId } = await auth();
  if (!userId) {
    redirect('/sign-in');
  }

  const { studentId: rawStudentId } = await props.params;
  let decodedStudentId: string;
  try {
    decodedStudentId = decodeURIComponent(rawStudentId);
  } catch {
    notFound();
  }

  const student = await getCoachStudentDetail(userId, decodedStudentId);
  if (!student) {
    notFound();
  }

  const statusLabel = normalizeCoachStatus(student.eligibilityStatus)
    .toLowerCase()
    .replace(/_/g, ' ');

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Button asChild variant="ghost" size="sm">
          <Link href="/coach/dashboard">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to Dashboard
          </Link>
        </Button>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-3xl font-bold tracking-tight">{student.name}</h1>
          <p className="text-muted-foreground">
            {student.studentId} · {student.sport}
            {student.team ? ` (${student.team})` : ''}
            {student.major ? ` · ${student.major}` : ''}
          </p>
          {student.email && (
            <p className="text-sm text-muted-foreground">
              <a
                href={`mailto:${student.email}`}
                className="inline-flex items-center gap-1.5 text-primary hover:underline"
              >
                <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                {student.email}
              </a>
            </p>
          )}
        </div>
        <Badge variant={eligibilityBadgeVariant(student.eligibilityStatus)}>
          {statusLabel}
        </Badge>
      </div>

      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Cumulative GPA</CardDescription>
            <CardTitle>{student.gpa !== null ? student.gpa.toFixed(2) : 'N/A'}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Credit Hours</CardDescription>
            <CardTitle>{student.creditHours}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Academic Standing</CardDescription>
            <CardTitle className="text-base">{student.academicStanding ?? 'N/A'}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Advisor</CardDescription>
            <CardTitle className="text-base">{student.advisor ?? 'Unassigned'}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent Alerts</CardTitle>
          <CardDescription>Academic and eligibility alerts on file</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {student.alerts.length === 0 ? (
            <p className="text-sm text-muted-foreground">No alerts recorded.</p>
          ) : (
            student.alerts.map((alert) => (
              <div key={alert.id} className="rounded-md border p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-medium">{alert.title}</span>
                    <span className="ml-2 text-xs text-muted-foreground">
                      {alert.createdAt.slice(0, 10)}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <Badge variant={alertSeverityVariant(alert.severity)}>
                      {alert.severity}
                    </Badge>
                    <Badge variant="outline">{alert.status}</Badge>
                  </div>
                </div>
                <p className="mt-1 text-muted-foreground">{alert.message}</p>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recent Compliance Records</CardTitle>
          <CardDescription>Term GPA, cumulative GPA, and Progress-Toward-Degree checks</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {student.complianceRecords.length === 0 ? (
            <p className="text-sm text-muted-foreground">No compliance checks recorded.</p>
          ) : (
            student.complianceRecords.map((rec) => (
              <div
                key={rec.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"
              >
                <div>
                  <span className="font-medium">
                    {rec.term} ({rec.academicYear})
                  </span>
                  <span className="ml-3 text-muted-foreground">
                    Term GPA {rec.termGpa.toFixed(2)} · Cum GPA {rec.cumulativeGpa.toFixed(2)} ·{' '}
                    {rec.creditHours} cr · {Math.round(rec.progressPercent)}% PTD
                  </span>
                </div>
                <Badge variant={rec.isEligible ? 'eligible' : 'ineligible'}>
                  {rec.isEligible ? 'Eligible' : 'Ineligible'}
                </Badge>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recent Progress Reports</CardTitle>
          <CardDescription>Faculty academic progress check-ins (read-only)</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {student.progressReports.length === 0 ? (
            <p className="text-sm text-muted-foreground">No progress reports on file.</p>
          ) : (
            student.progressReports.map((report) => (
              <div key={report.id} className="rounded-md border p-3 text-sm space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-medium">
                      {report.courseId} — {report.courseName}
                    </span>
                    <span className="ml-2 text-xs text-muted-foreground">
                      {report.instructor} · {report.term} {report.academicYear}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {report.currentGrade && (
                      <Badge variant="outline">Grade: {report.currentGrade}</Badge>
                    )}
                    {report.attendance && (
                      <Badge variant="secondary">Attendance: {report.attendance}</Badge>
                    )}
                    <span className="text-xs text-muted-foreground">
                      {report.submittedAt.slice(0, 10)}
                    </span>
                  </div>
                </div>
                {report.comments && (
                  <p className="text-muted-foreground">{report.comments}</p>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Active Intervention Plans</CardTitle>
          <CardDescription>Current academic support plans coordinated by staff (read-only)</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {student.interventionPlans.length === 0 ? (
            <p className="text-sm text-muted-foreground">No active intervention plans.</p>
          ) : (
            student.interventionPlans.map((plan) => (
              <div key={plan.id} className="rounded-md border p-3 text-sm space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{plan.title}</span>
                  <div className="flex gap-2">
                    <Badge variant="outline">{plan.planType}</Badge>
                    <Badge variant="info">{plan.status}</Badge>
                  </div>
                </div>
                <p className="text-muted-foreground">{plan.description}</p>
                <p className="text-xs text-muted-foreground">
                  Started {plan.startDate.slice(0, 10)}
                  {plan.endDate ? ` · Ends ${plan.endDate.slice(0, 10)}` : ''}
                </p>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
