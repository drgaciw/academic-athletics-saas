import { auth } from '@clerk/nextjs/server';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { prisma } from '@aah/database';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@aah/ui';
import { ArrowLeft, ExternalLink, Scale } from 'lucide-react';
import { safeExternalUrl } from '@/lib/security/safe-url';

const SOURCE_TYPES = ['NCAA', 'SUMMIT_LEAGUE', 'STATE_OK', 'FEDERAL'] as const;
const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const;

type SourceTypeFilter = (typeof SOURCE_TYPES)[number];
type SeverityFilter = (typeof SEVERITIES)[number];

function isValidSourceType(value: string | undefined): value is SourceTypeFilter {
  return Boolean(value && (SOURCE_TYPES as readonly string[]).includes(value));
}

function isValidSeverity(value: string | undefined): value is SeverityFilter {
  return Boolean(value && (SEVERITIES as readonly string[]).includes(value));
}

function severityBadgeVariant(
  severity: string
): 'destructive' | 'warning' | 'secondary' | 'outline' {
  const upper = severity.trim().toUpperCase();
  if (upper === 'CRITICAL') return 'destructive';
  if (upper === 'HIGH') return 'warning';
  if (upper === 'MEDIUM') return 'secondary';
  return 'outline';
}

function buildFilterHref(params: { sourceType?: string; severity?: string }): string {
  const qs = new URLSearchParams();
  if (params.sourceType) qs.set('sourceType', params.sourceType);
  if (params.severity) qs.set('severity', params.severity);
  const query = qs.toString();
  return query ? `/coach/updates?${query}` : '/coach/updates';
}

export default async function CoachUpdatesPage(props: {
  searchParams?: Promise<{ sourceType?: string; severity?: string }>;
}) {
  const { userId } = await auth();
  if (!userId) {
    redirect('/sign-in');
  }

  const coach = await prisma.user.findFirst({
    where: { clerkId: userId, role: 'COACH' },
    select: { id: true },
  });

  if (!coach) {
    redirect('/');
  }

  const resolvedSearchParams = (await props.searchParams) ?? {};
  const rawSourceType = resolvedSearchParams.sourceType?.trim().toUpperCase();
  const rawSeverity = resolvedSearchParams.severity?.trim().toUpperCase();
  const activeSourceType = isValidSourceType(rawSourceType) ? rawSourceType : undefined;
  const activeSeverity = isValidSeverity(rawSeverity) ? rawSeverity : undefined;

  const changes = await prisma.regulationChange.findMany({
    where: {
      coachVisible: true,
      ...(activeSeverity ? { severity: activeSeverity } : {}),
      ...(activeSourceType ? { source: { sourceType: activeSourceType } } : {}),
    },
    orderBy: { detectedAt: 'desc' },
    take: 50,
    include: {
      source: { select: { sourceType: true, name: true } },
    },
  });

  const hasActiveFilters = Boolean(activeSourceType || activeSeverity);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Button asChild variant="ghost" size="sm">
          <Link href="/coach/dashboard">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Dashboard
          </Link>
        </Button>
      </div>

      <div>
        <h1 className="text-3xl font-bold tracking-tight">Regulation updates</h1>
        <p className="text-muted-foreground">
          Institution-approved highlights from NCAA, Oklahoma, federal, and Summit League feeds.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-4 text-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium text-muted-foreground">Source:</span>
          <Button
            asChild
            variant={!activeSourceType ? 'default' : 'outline'}
            size="sm"
          >
            <Link href={buildFilterHref({ severity: activeSeverity })}>All</Link>
          </Button>
          {SOURCE_TYPES.map((st) => (
            <Button
              key={st}
              asChild
              variant={activeSourceType === st ? 'default' : 'outline'}
              size="sm"
            >
              <Link href={buildFilterHref({ sourceType: st, severity: activeSeverity })}>
                {st.replace('_', ' ')}
              </Link>
            </Button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium text-muted-foreground">Severity:</span>
          <Button
            asChild
            variant={!activeSeverity ? 'default' : 'outline'}
            size="sm"
          >
            <Link href={buildFilterHref({ sourceType: activeSourceType })}>All</Link>
          </Button>
          {SEVERITIES.map((sev) => (
            <Button
              key={sev}
              asChild
              variant={activeSeverity === sev ? 'default' : 'outline'}
              size="sm"
            >
              <Link href={buildFilterHref({ sourceType: activeSourceType, severity: sev })}>
                {sev}
              </Link>
            </Button>
          ))}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Scale className="h-5 w-5" />
            Feed changes
          </CardTitle>
          <CardDescription>
            {changes.length === 0
              ? 'No matching coach-visible updates found.'
              : `Showing ${changes.length} ${changes.length === 1 ? 'update' : 'updates'}.`}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {changes.length === 0 ? (
            <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              <p>
                {hasActiveFilters
                  ? 'No regulation updates match the selected filters.'
                  : 'No coach-visible updates yet. Compliance may still be reviewing sources.'}
              </p>
              {hasActiveFilters && (
                <Button asChild variant="outline" size="sm" className="mt-3">
                  <Link href="/coach/updates">Clear filters</Link>
                </Button>
              )}
            </div>
          ) : (
            changes.map((c) => {
              const safeUrl = safeExternalUrl(c.evidenceUrl);
              const heading = c.title ?? 'Regulation update';
              return (
                <div
                  key={c.id}
                  id={c.id}
                  className="scroll-mt-20 rounded-lg border bg-card p-4 text-card-foreground shadow-sm"
                >
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <Badge variant="outline">{c.source.sourceType}</Badge>
                    <Badge variant={severityBadgeVariant(c.severity)}>{c.severity}</Badge>
                    <span className="text-xs font-medium text-muted-foreground">
                      {c.source.name}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {c.detectedAt.toISOString().slice(0, 10)}
                    </span>
                  </div>
                  <h3 className="font-semibold">{heading}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{c.summary}</p>
                  {safeUrl ? (
                    <a
                      href={safeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`View source evidence for ${heading} (opens in new tab)`}
                      className="mt-2 inline-flex items-center gap-1 text-sm text-primary underline"
                    >
                      Source / evidence
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
              );
            })
          )}
        </CardContent>
      </Card>
    </div>
  );
}
