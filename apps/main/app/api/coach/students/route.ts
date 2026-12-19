import { NextRequest, NextResponse } from 'next/server';
import { getCoachDashboardData, normalizeCoachStatus } from '@/lib/coach/queries';
import { NO_STORE_HEADERS, requireCoachApiAccess } from '../auth';

export async function GET(request: NextRequest) {
  const access = await requireCoachApiAccess();
  if (!access.ok) return access.response;

  try {
    const data = await getCoachDashboardData(access.clerkId);
    if (!data) {
      return NextResponse.json(
        { error: { code: 'NOT_FOUND', message: 'Coach roster not found' } },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const { searchParams } = new URL(request.url);
    const statusParam = searchParams.get('status')?.trim();
    const searchParam = searchParams.get('search')?.trim().toLowerCase();
    const limitParam = searchParams.get('limit');
    const offsetParam = searchParams.get('offset');

    let filtered = data.students;

    if (statusParam) {
      const targetStatus = normalizeCoachStatus(statusParam);
      filtered = filtered.filter(
        (s) => normalizeCoachStatus(s.eligibilityStatus) === targetStatus
      );
    }

    if (searchParam) {
      filtered = filtered.filter(
        (s) =>
          s.name.toLowerCase().includes(searchParam) ||
          s.studentId.toLowerCase().includes(searchParam) ||
          s.sport.toLowerCase().includes(searchParam) ||
          (s.team ? s.team.toLowerCase().includes(searchParam) : false)
      );
    }

    const total = filtered.length;

    const parsedOffset =
      offsetParam !== null && offsetParam !== ''
        ? Number.parseInt(offsetParam, 10)
        : undefined;
    const offset =
      parsedOffset !== undefined && Number.isFinite(parsedOffset) && parsedOffset >= 0
        ? parsedOffset
        : 0;

    const parsedLimit =
      limitParam !== null && limitParam !== ''
        ? Number.parseInt(limitParam, 10)
        : undefined;
    const limit =
      parsedLimit !== undefined && Number.isFinite(parsedLimit) && parsedLimit >= 0
        ? Math.min(100, parsedLimit)
        : undefined;

    const students =
      limit !== undefined
        ? filtered.slice(offset, offset + limit)
        : filtered.slice(offset);

    return NextResponse.json(
      {
        students,
        total,
        offset,
        limit: limit ?? students.length,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error('Error loading coach students:', error);
    return NextResponse.json(
      { error: { code: 'INTERNAL_ERROR', message: 'Failed to load coach students' } },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
