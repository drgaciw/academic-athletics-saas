'use client';

import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  Badge,
  Button,
  DataTable,
  Avatar,
} from '@aah/ui';
import { type ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  Users,
  TrendingUp,
  Award,
  Scale,
  Info,
} from 'lucide-react';
import Link from 'next/link';
import type { CoachDashboardData, CoachStudentRow } from '@/lib/coach/queries';

export interface RegulationDigestItem {
  id: string;
  title: string | null;
  summary: string;
  detectedAt: string;
  severity: string;
  sourceType: string;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

function severityVariant(
  severity: string
): 'destructive' | 'warning' | 'secondary' | 'outline' {
  const upper = severity.trim().toUpperCase();
  if (upper === 'CRITICAL') return 'destructive';
  if (upper === 'HIGH') return 'warning';
  if (upper === 'MEDIUM') return 'secondary';
  return 'outline';
}

const columns: ColumnDef<CoachStudentRow>[] = [
  {
    accessorKey: 'name',
    header: 'Student',
    cell: ({ row }) => {
      const student = row.original;
      return (
        <div className="flex items-center gap-3">
          <Avatar fallback={getInitials(student.name)} size="sm" />
          <div>
            <div className="font-medium">{student.name}</div>
            <div className="text-xs text-muted-foreground">{student.studentId}</div>
          </div>
        </div>
      );
    },
  },
  {
    accessorKey: 'sport',
    header: 'Sport / Team',
    cell: ({ row }) => {
      const student = row.original;
      return (
        <div>
          <div className="text-sm">{student.sport}</div>
          {student.team && (
            <div className="text-xs text-muted-foreground">{student.team}</div>
          )}
        </div>
      );
    },
  },
  {
    accessorKey: 'gpa',
    header: 'GPA',
    sortUndefined: 'last',
    cell: ({ row }) => {
      const gpa = row.getValue('gpa') as number | undefined;
      if (gpa === undefined) return <span className="text-muted-foreground">N/A</span>;
      const color =
        gpa >= 3.0
          ? 'text-green-600'
          : gpa >= 2.5
            ? 'text-amber-700 dark:text-amber-400'
            : 'text-red-600';
      return <span className={`font-semibold ${color}`}>{gpa.toFixed(2)}</span>;
    },
  },
  {
    accessorKey: 'creditHours',
    header: 'Credits',
  },
  {
    accessorKey: 'eligibilityStatus',
    header: 'Status',
    cell: ({ row }) => {
      const rawStatus = String(row.getValue('eligibilityStatus') ?? 'pending');
      const normalized = rawStatus.trim().toLowerCase().replace(/[\s_]+/g, '-');
      const variant =
        normalized === 'eligible'
          ? 'eligible'
          : normalized === 'at-risk'
            ? 'at-risk'
            : normalized === 'pending' || normalized === 'pending-review'
              ? 'pending-review'
              : 'ineligible';
      return (
        <Badge variant={variant as 'eligible' | 'at-risk' | 'pending-review' | 'ineligible'}>
          {normalized.replace(/-/g, ' ')}
        </Badge>
      );
    },
  },
  {
    accessorKey: 'alertCount',
    header: 'Alerts',
    cell: ({ row }) => {
      const count = row.getValue('alertCount') as number;
      if (count === 0) return <span className="text-muted-foreground">—</span>;
      return (
        <Badge variant={count >= 3 ? 'destructive' : 'warning'}>{count}</Badge>
      );
    },
  },
  {
    id: 'actions',
    enableSorting: false,
    cell: ({ row }) => {
      const student = row.original;
      return (
        <Button asChild variant="outline" size="sm">
          <Link href={`/coach/students/${encodeURIComponent(student.studentId)}`}>
            View Details
          </Link>
        </Button>
      );
    },
  },
];

function buildAttentionSummary(ineligibleCount: number, atRiskCount: number): string {
  const parts: string[] = [];
  if (ineligibleCount > 0) {
    parts.push(
      `${ineligibleCount} ineligible ${ineligibleCount === 1 ? 'athlete' : 'athletes'}`
    );
  }
  if (atRiskCount > 0) {
    parts.push(
      `${atRiskCount} at-risk ${atRiskCount === 1 ? 'athlete' : 'athletes'}`
    );
  }
  const total = ineligibleCount + atRiskCount;
  return `${parts.join(' and ')} ${total === 1 ? 'requires' : 'require'} attention for academic compliance.`;
}

export function CoachDashboardClient({
  data,
  regulationDigest = [],
}: {
  data: CoachDashboardData;
  regulationDigest?: RegulationDigestItem[];
}) {
  const hasAttentionNeeded = data.ineligibleCount > 0 || data.atRiskCount > 0;
  const displayTeamGpa =
    data.averageGpa === null || data.totalStudents === 0
      ? 'N/A'
      : data.averageGpa.toFixed(2);
  const displayEligibilityRate =
    data.totalStudents === 0 ? 'N/A' : `${data.eligibilityRate.toFixed(1)}%`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">
          Coach Dashboard{data.sport ? ` — ${data.sport}` : ''}
        </h1>
        <p className="text-muted-foreground">
          Monitor your student-athletes&apos; academic performance and compliance
        </p>
      </div>

      {!data.hasProfile && (
        <Card className="border-amber-200 bg-amber-50/70">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Info className="h-5 w-5 text-amber-700 dark:text-amber-400" />
              Coach profile not yet configured
            </CardTitle>
            <CardDescription>
              Your account has coach access, but no sport or team assignment is linked yet.
              Contact Athletics Administration to associate your coach profile so your roster
              appears here.
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      <Card className="border-blue-200 bg-blue-50/50">
        <CardHeader className="flex flex-row items-start justify-between space-y-0">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Scale className="h-5 w-5 text-blue-700" />
              Regulation updates (digest)
            </CardTitle>
            <CardDescription>
              NCAA, conference, and state governance feeds reviewed by compliance — coach-ready
              highlights only.
            </CardDescription>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href="/coach/updates">View all</Link>
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {regulationDigest.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No coach-visible regulation updates yet. Check back or click &ldquo;View all&rdquo;
              for the full feed history.
            </p>
          ) : (
            regulationDigest.map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-1 rounded-md border border-blue-100 bg-white/80 p-3 text-sm"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">{item.sourceType}</Badge>
                  <Badge variant={severityVariant(item.severity)}>{item.severity}</Badge>
                  <span className="text-xs text-muted-foreground">
                    {item.detectedAt.slice(0, 10)}
                  </span>
                </div>
                <Link
                  href={`/coach/updates#${encodeURIComponent(item.id)}`}
                  className="font-medium hover:underline"
                >
                  {item.title ?? 'Regulation update'}
                </Link>
                <p className="text-xs text-muted-foreground line-clamp-2">{item.summary}</p>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Athletes</CardTitle>
            <Users className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{data.totalStudents}</div>
            <p className="text-xs text-muted-foreground">
              {data.eligibleCount} eligible
              {data.pendingCount > 0 ? ` · ${data.pendingCount} pending` : ''}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Eligibility Rate</CardTitle>
            <Award className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">{displayEligibilityRate}</div>
            <p className="text-xs text-muted-foreground">NCAA compliance</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Team GPA</CardTitle>
            <TrendingUp className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{displayTeamGpa}</div>
            <p className="text-xs text-muted-foreground">Average across athletes with GPA</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Active Alerts</CardTitle>
            <AlertTriangle className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-orange-600">{data.activeAlerts}</div>
            <p className="text-xs text-muted-foreground">
              {data.criticalAlerts} critical · {data.highAlerts} high
            </p>
          </CardContent>
        </Card>
      </div>

      {hasAttentionNeeded && (
        <Card className="border-orange-200 bg-orange-50">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-orange-600" />
              Athletes Requiring Attention
            </CardTitle>
            <CardDescription>
              {buildAttentionSummary(data.ineligibleCount, data.atRiskCount)}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-sm">
              Review student progress and coordinate intervention plans with academic support staff.
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>My Student Athletes</CardTitle>
          <CardDescription>
            Monitor academic performance and eligibility status
          </CardDescription>
        </CardHeader>
        <CardContent>
          {data.students.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {data.hasProfile
                ? 'No student-athletes are currently assigned to your roster.'
                : 'Roster will appear once your coach profile is linked to a sport and team.'}
            </p>
          ) : (
            <DataTable
              columns={columns}
              data={data.students}
              searchable
              searchColumn="name"
              searchPlaceholder="Search athletes by name..."
              paginated
              pageSize={10}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
