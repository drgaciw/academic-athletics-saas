'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { Alert, AlertDescription, AlertTitle, Button } from '@aah/ui';

export default function CoachError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Coach portal error:', error);
  }, [error]);

  return (
    <div className="mx-auto max-w-2xl space-y-4 py-8">
      <Alert variant="error">
        <AlertTitle>Unable to load Coach Portal</AlertTitle>
        <AlertDescription>
          <p>{error.message || 'An unexpected error occurred while loading coach data.'}</p>
          {error.digest && (
            <p className="mt-2 text-xs opacity-75">Error ID: {error.digest}</p>
          )}
        </AlertDescription>
      </Alert>
      <div className="flex gap-3">
        <Button onClick={reset}>Try again</Button>
        <Button asChild variant="outline">
          <Link href="/coach/dashboard">Back to Dashboard</Link>
        </Button>
      </div>
    </div>
  );
}
