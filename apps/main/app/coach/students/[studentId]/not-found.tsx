import Link from 'next/link';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@aah/ui';

export default function CoachStudentNotFound() {
  return (
    <div className="mx-auto max-w-lg py-12">
      <Card>
        <CardHeader>
          <CardTitle>Student athlete not found</CardTitle>
          <CardDescription>
            This athlete either does not exist or is not assigned to your sport and team roster.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild>
            <Link href="/coach/dashboard">Back to Coach Dashboard</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
