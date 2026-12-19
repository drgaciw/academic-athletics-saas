import { NextRequest, NextResponse } from 'next/server';
import { getCoachStudentDetail } from '@/lib/coach/queries';
import { NO_STORE_HEADERS, requireCoachApiAccess } from '../../auth';

export async function GET(
  _request: NextRequest,
  props: { params: Promise<{ studentId: string }> }
) {
  const access = await requireCoachApiAccess();
  if (!access.ok) return access.response;

  const { studentId: rawStudentId } = await props.params;
  let studentId: string;
  try {
    studentId = decodeURIComponent(rawStudentId).trim();
  } catch {
    return NextResponse.json(
      { error: { code: 'NOT_FOUND', message: 'Student not found' } },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  if (!studentId) {
    return NextResponse.json(
      { error: { code: 'NOT_FOUND', message: 'Student not found' } },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const detail = await getCoachStudentDetail(access.clerkId, studentId);
    if (!detail) {
      return NextResponse.json(
        { error: { code: 'NOT_FOUND', message: 'Student not found' } },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(detail, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('Error loading coach student detail:', error);
    return NextResponse.json(
      { error: { code: 'INTERNAL_ERROR', message: 'Failed to load student detail' } },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
