import { prisma } from '@aah/database';

export interface CoachStudentRow {
  id: string;
  studentId: string;
  name: string;
  sport: string;
  team?: string;
  gpa?: number;
  creditHours: number;
  eligibilityStatus: string;
  academicStanding?: string;
  alertCount: number;
}

export interface CoachDashboardData {
  hasProfile: boolean;
  sport: string | null;
  totalStudents: number;
  eligibleCount: number;
  atRiskCount: number;
  ineligibleCount: number;
  pendingCount: number;
  averageGpa: number | null;
  eligibilityRate: number;
  activeAlerts: number;
  criticalAlerts: number;
  highAlerts: number;
  students: CoachStudentRow[];
}

export interface CoachProgressReport {
  id: string;
  courseId: string;
  courseName: string;
  instructor: string;
  term: string;
  academicYear: string;
  currentGrade: string | null;
  attendance: string | null;
  effort: string | null;
  comments: string | null;
  concerns: string[];
  submittedAt: string;
}

export interface CoachInterventionPlan {
  id: string;
  planType: string;
  title: string;
  description: string;
  status: string;
  startDate: string;
  endDate: string | null;
}

export interface CoachStudentDetail {
  id: string;
  studentId: string;
  name: string;
  email: string;
  sport: string;
  team: string | null;
  major: string | null;
  gpa: number | null;
  creditHours: number;
  eligibilityStatus: string;
  academicStanding: string | null;
  advisor: string | null;
  alerts: Array<{
    id: string;
    title: string;
    message: string;
    severity: string;
    status: string;
    createdAt: string;
  }>;
  complianceRecords: Array<{
    id: string;
    term: string;
    academicYear: string;
    termGpa: number;
    cumulativeGpa: number;
    creditHours: number;
    progressPercent: number;
    isEligible: boolean;
    createdAt: string;
  }>;
  progressReports: CoachProgressReport[];
  interventionPlans: CoachInterventionPlan[];
}

export function normalizeCoachStatus(status: string | null | undefined): string {
  return String(status ?? 'PENDING').trim().toUpperCase().replace(/[\s-]+/g, '_');
}

export function formatStudentName(
  user: { firstName?: string | null; lastName?: string | null } | null | undefined,
  studentId: string
): string {
  const parts = [user?.firstName?.trim(), user?.lastName?.trim()].filter(Boolean);
  return parts.join(' ') || studentId;
}

function coachCanAccessStudent(
  coachProfile: { sport: string; teams: string[] } | null,
  student: { sport: string; team: string | null }
): boolean {
  if (!coachProfile) return false;
  const coachSport = coachProfile.sport?.trim().toLowerCase() ?? '';
  if (!coachSport) return false;

  const studentSport = student.sport?.trim().toLowerCase() ?? '';
  if (!studentSport || studentSport !== coachSport) return false;

  const normalizedTeams = (coachProfile.teams ?? [])
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  if (normalizedTeams.length === 0) return true;

  const studentTeamLower = student.team?.trim().toLowerCase() ?? '';
  if (!studentTeamLower) return false;

  return normalizedTeams.includes(studentTeamLower);
}

export async function getCoachDashboardData(
  clerkUserId: string
): Promise<CoachDashboardData | null> {
  const coach = await prisma.user.findFirst({
    where: { clerkId: clerkUserId, role: 'COACH' },
    select: {
      id: true,
      coachProfile: {
        select: { sport: true, teams: true },
      },
    },
  });

  if (!coach) return null;

  const hasProfile = Boolean(coach.coachProfile);
  const sport = coach.coachProfile?.sport?.trim() || null;

  const profiles = sport
    ? await prisma.studentProfile.findMany({
        where: {
          sport: { equals: sport, mode: 'insensitive' },
        },
        include: {
          user: {
            select: { firstName: true, lastName: true },
          },
          alerts: {
            where: { status: { in: ['ACTIVE', 'ACKNOWLEDGED'] } },
            select: { id: true, severity: true, status: true },
          },
        },
        orderBy: { studentId: 'asc' },
      })
    : [];

  const scoped = profiles.filter((p) =>
    coachCanAccessStudent(coach.coachProfile, { sport: p.sport, team: p.team })
  );

  let eligibleCount = 0;
  let atRiskCount = 0;
  let ineligibleCount = 0;
  let pendingCount = 0;
  let gpaSum = 0;
  let gpaCount = 0;
  let activeAlerts = 0;
  let criticalAlerts = 0;
  let highAlerts = 0;

  const students: CoachStudentRow[] = scoped.map((p) => {
    const status = normalizeCoachStatus(p.eligibilityStatus);
    if (status === 'ELIGIBLE') eligibleCount += 1;
    else if (status === 'AT_RISK') atRiskCount += 1;
    else if (status === 'INELIGIBLE') ineligibleCount += 1;
    else if (status === 'PENDING' || status === 'PENDING_REVIEW') pendingCount += 1;

    if (typeof p.gpa === 'number' && Number.isFinite(p.gpa)) {
      gpaSum += p.gpa;
      gpaCount += 1;
    }

    const alerts = p.alerts ?? [];
    activeAlerts += alerts.length;
    criticalAlerts += alerts.filter((a) => String(a.severity).toUpperCase() === 'CRITICAL').length;
    highAlerts += alerts.filter((a) => String(a.severity).toUpperCase() === 'HIGH').length;

    return {
      id: p.id,
      studentId: p.studentId,
      name: formatStudentName(p.user, p.studentId),
      sport: p.sport,
      team: p.team ?? undefined,
      gpa: p.gpa ?? undefined,
      creditHours: p.creditHours,
      eligibilityStatus: p.eligibilityStatus,
      academicStanding: p.academicStanding ?? undefined,
      alertCount: alerts.length,
    };
  });

  const totalStudents = students.length;
  return {
    hasProfile,
    sport,
    totalStudents,
    eligibleCount,
    atRiskCount,
    ineligibleCount,
    pendingCount,
    averageGpa: gpaCount > 0 ? gpaSum / gpaCount : null,
    eligibilityRate: totalStudents > 0 ? (eligibleCount / totalStudents) * 100 : 0,
    activeAlerts,
    criticalAlerts,
    highAlerts,
    students,
  };
}

export async function getCoachStudentDetail(
  clerkUserId: string,
  studentId: string
): Promise<CoachStudentDetail | null> {
  const coach = await prisma.user.findFirst({
    where: { clerkId: clerkUserId, role: 'COACH' },
    select: {
      id: true,
      coachProfile: {
        select: { sport: true, teams: true },
      },
    },
  });

  if (!coach || !coach.coachProfile) return null;

  const student = await prisma.studentProfile.findFirst({
    where: { studentId },
    include: {
      user: {
        select: { firstName: true, lastName: true, email: true },
      },
      alerts: {
        orderBy: { createdAt: 'desc' },
        take: 10,
      },
      complianceRecords: {
        orderBy: { createdAt: 'desc' },
        take: 5,
      },
      progressReports: {
        orderBy: { submittedAt: 'desc' },
        take: 5,
      },
      interventionPlans: {
        where: { status: 'ACTIVE' },
        orderBy: { startDate: 'desc' },
        take: 5,
      },
    },
  });

  if (!student) return null;
  if (!coachCanAccessStudent(coach.coachProfile, { sport: student.sport, team: student.team })) {
    return null;
  }

  return {
    id: student.id,
    studentId: student.studentId,
    name: formatStudentName(student.user, student.studentId),
    email: student.user.email,
    sport: student.sport,
    team: student.team,
    major: student.major,
    gpa: student.gpa,
    creditHours: student.creditHours,
    eligibilityStatus: student.eligibilityStatus,
    academicStanding: student.academicStanding,
    advisor: student.advisor,
    alerts: (student.alerts ?? []).map((a) => ({
      id: a.id,
      title: a.title,
      message: a.message,
      severity: String(a.severity),
      status: a.status,
      createdAt: a.createdAt.toISOString(),
    })),
    complianceRecords: (student.complianceRecords ?? []).map((r) => ({
      id: r.id,
      term: r.term,
      academicYear: r.academicYear,
      termGpa: r.termGpa,
      cumulativeGpa: r.cumulativeGpa,
      creditHours: r.creditHours,
      progressPercent: r.progressPercent,
      isEligible: r.isEligible,
      createdAt: r.createdAt.toISOString(),
    })),
    progressReports: (student.progressReports ?? []).map((pr) => ({
      id: pr.id,
      courseId: pr.courseId,
      courseName: pr.courseName,
      instructor: pr.instructor,
      term: pr.term,
      academicYear: pr.academicYear,
      currentGrade: pr.currentGrade,
      attendance: pr.attendance,
      effort: pr.effort,
      comments: pr.comments,
      concerns: pr.concerns ?? [],
      submittedAt: pr.submittedAt.toISOString(),
    })),
    interventionPlans: (student.interventionPlans ?? []).map((ip) => ({
      id: ip.id,
      planType: ip.planType,
      title: ip.title,
      description: ip.description,
      status: ip.status,
      startDate: ip.startDate.toISOString(),
      endDate: ip.endDate ? ip.endDate.toISOString() : null,
    })),
  };
}
