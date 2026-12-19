import { NextResponse } from 'next/server';
import { getCoachDashboardData } from '@/lib/coach/queries';
import { NO_STORE_HEADERS, requireCoachApiAccess } from '../auth';

export async function GET() {
  const access = await requireCoachApiAccess();
  if (!access.ok) return access.response;

  try {
    const data = await getCoachDashboardData(access.clerkId);
    if (!data) {
      return NextResponse.json(
        { error: { code: 'NOT_FOUND', message: 'Coach dashboard not found' } },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(data, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('Error loading coach dashboard:', error);
    return NextResponse.json(
      { error: { code: 'INTERNAL_ERROR', message: 'Failed to load coach dashboard' } },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
