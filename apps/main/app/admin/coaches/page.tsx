import { prisma } from '@aah/database';
import { Card, CardHeader, CardTitle, CardContent, Badge } from '@aah/ui';

export const dynamic = 'force-dynamic';

export default async function AdminCoachesPage() {
  const coaches = await prisma.user.findMany({
    where: { role: 'COACH' },
    include: { coachProfile: true },
    orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Coaching Staff</h1>
        <p className="text-muted-foreground">
          Registered coach accounts and sport/team assignments
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Coaches ({coaches.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {coaches.length === 0 ? (
            <p className="text-sm text-muted-foreground">No coach accounts found.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">Name</th>
                    <th className="py-2 pr-4 font-medium">Email</th>
                    <th className="py-2 pr-4 font-medium">Sport</th>
                    <th className="py-2 pr-4 font-medium">Title</th>
                    <th className="py-2 pr-4 font-medium">Teams</th>
                  </tr>
                </thead>
                <tbody>
                  {coaches.map((coach) => {
                    const name =
                      [coach.firstName, coach.lastName].filter(Boolean).join(' ') || coach.email;
                    const teams = coach.coachProfile?.teams ?? [];
                    return (
                      <tr key={coach.id} className="border-b last:border-b-0">
                        <td className="py-3 pr-4 font-medium">{name}</td>
                        <td className="py-3 pr-4 text-muted-foreground">{coach.email}</td>
                        <td className="py-3 pr-4">{coach.coachProfile?.sport || 'Unassigned'}</td>
                        <td className="py-3 pr-4">{coach.coachProfile?.title || '—'}</td>
                        <td className="py-3 pr-4">
                          {teams.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {teams.map((team) => (
                                <Badge key={team} variant="secondary">
                                  {team}
                                </Badge>
                              ))}
                            </div>
                          ) : (
                            <span className="text-muted-foreground">All</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
