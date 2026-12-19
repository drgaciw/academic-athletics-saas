import * as healthRoute from '../app/api/health/route';

describe('Student /api/health hardening', () => {
  it('exports dynamic = force-dynamic', () => {
    expect((healthRoute as { dynamic?: string }).dynamic).toBe('force-dynamic');
  });

  it('returns 200 with Cache-Control: no-store, max-age=0', async () => {
    const res = await healthRoute.GET();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store, max-age=0');
  });
});
