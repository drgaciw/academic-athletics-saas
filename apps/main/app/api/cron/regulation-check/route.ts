/**
 * Vercel Cron → forwards to compliance service internal regulation cron.
 * Secure with CRON_SECRET (or REGULATION_CRON_SECRET) Authorization: Bearer.
 */

import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { getServiceUrl } from '@/lib/services';

export const dynamic = 'force-dynamic';

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function secretsMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(request: Request) {
  const auth = request.headers.get('authorization') ?? '';
  const cronSecret =
    nonEmpty(process.env.CRON_SECRET) ?? nonEmpty(process.env.REGULATION_CRON_SECRET);
  if (!cronSecret || !secretsMatch(auth, `Bearer ${cronSecret}`)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const complianceBase = nonEmpty(process.env.REGULATION_SERVICE_URL) ?? getServiceUrl('compliance');
  const regulationSecret =
    nonEmpty(process.env.REGULATION_CRON_SECRET) ?? cronSecret;

  let res: Response;
  try {
    res = await fetch(`${complianceBase}/internal/cron/regulation-check`, {
      method: 'POST',
      headers: {
        'X-Regulation-Cron-Secret': regulationSecret,
        'Content-Type': 'application/json',
      },
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(55000),
    });
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'TimeoutError';
    return NextResponse.json(
      { error: isTimeout ? 'Compliance service timed out' : 'Compliance service unreachable' },
      { status: isTimeout ? 504 : 502 }
    );
  }

  const text = await res.text();
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { raw: text };
  }

  return NextResponse.json(body, { status: res.status });
}
