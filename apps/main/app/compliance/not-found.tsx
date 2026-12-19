import Link from 'next/link';
import { Button } from '@aah/ui';

export default function ComplianceNotFound() {
  return (
    <div className="container mx-auto max-w-lg space-y-4 p-6">
      <h1 className="text-2xl font-bold">Regulation record not found</h1>
      <p className="text-sm text-muted-foreground">
        The requested compliance regulation change could not be found.
      </p>
      <Button asChild>
        <Link href="/compliance">Back to Compliance</Link>
      </Button>
    </div>
  );
}
