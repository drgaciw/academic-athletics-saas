'use client';

import Link from 'next/link';
import { Button } from '@aah/ui';

export default function ComplianceError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="container mx-auto max-w-lg space-y-4 p-6">
      <h1 className="text-2xl font-bold">Unable to load compliance data</h1>
      <p className="text-sm text-muted-foreground">
        {error.message || 'An unexpected error occurred.'}
      </p>
      <div className="flex gap-3">
        <Button type="button" onClick={reset}>
          Try again
        </Button>
        <Button asChild variant="outline">
          <Link href="/compliance">Back to Compliance</Link>
        </Button>
      </div>
    </div>
  );
}
