import Link from 'next/link';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@aah/ui';

export default function CoachNotFound() {
  return (
    <div className="mx-auto max-w-lg py-12">
      <Card>
        <CardHeader>
          <CardTitle>Page not found</CardTitle>
          <CardDescription>
            The Coach Portal page you requested could not be found.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild>
            <Link href="/coach/dashboard">Return to Coach Dashboard</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
