import Link from 'next/link';
import { Button } from '@aah/ui';

export default function AdminNotFound() {
  return (
    <div className="mx-auto max-w-lg space-y-4 p-6">
      <h1 className="text-2xl font-bold">Page not found</h1>
      <p className="text-sm text-muted-foreground">
        The requested admin resource could not be found.
      </p>
      <Button asChild>
        <Link href="/admin">Back to Admin Overview</Link>
      </Button>
    </div>
  );
}
