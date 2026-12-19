const mockAuth = jest.fn()
const mockUserFindUnique = jest.fn()
const mockEvalRunFindUnique = jest.fn()
const mockEvalRunFindMany = jest.fn()
const mockEvalBaselineFindMany = jest.fn()
const mockEvalBaselineCreate = jest.fn()

jest.mock('@clerk/nextjs/server', () => ({
  auth: () => mockAuth(),
}))

jest.mock('@aah/database', () => ({
  prisma: {
    user: {
      findUnique: (...args: unknown[]) => mockUserFindUnique(...args),
    },
    evalRun: {
      findUnique: (...args: unknown[]) => mockEvalRunFindUnique(...args),
      findMany: (...args: unknown[]) => mockEvalRunFindMany(...args),
    },
    evalBaseline: {
      findMany: (...args: unknown[]) => mockEvalBaselineFindMany(...args),
      create: (...args: unknown[]) => mockEvalBaselineCreate(...args),
    },
  },
}))

import { requireEvalsAccess } from '../auth'
import { GET as getRunDetail } from '../runs/[runId]/route'
import { GET as getTrends } from '../trends/route'
import { GET as getBaselines, POST as createBaseline } from '../baselines/route'

describe('Evals Prisma-backed API routes', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockAuth.mockResolvedValue({ userId: 'clerk-staff' })
    mockUserFindUnique.mockResolvedValue({ role: 'STAFF' })
  })

  describe('requireEvalsAccess', () => {
    it.each(['ADMIN', 'COMPLIANCE', 'STAFF'])('allows %s role', async (role) => {
      mockUserFindUnique.mockResolvedValue({ role })
      expect(await requireEvalsAccess()).toBeNull()
    })

    it.each(['STUDENT', 'COACH', 'FACULTY'])('blocks %s role with 403', async (role) => {
      mockUserFindUnique.mockResolvedValue({ role })
      const res = await requireEvalsAccess()
      expect(res?.status).toBe(403)
    })
  })

  describe('GET /api/evals/runs/[runId]', () => {
    it('returns 404 when run does not exist in Prisma', async () => {
      mockEvalRunFindUnique.mockResolvedValue(null)

      const res = await getRunDetail(new Request('http://localhost/api/evals/runs/missing'), {
        params: Promise.resolve({ runId: 'missing' }),
      })

      expect(res.status).toBe(404)
      expect(mockEvalRunFindUnique).toHaveBeenCalledWith({
        where: { id: 'missing' },
        include: { results: true, metrics: true },
      })
    })

    it('returns real Prisma run report and results', async () => {
      const createdAt = new Date('2026-04-10T10:00:00.000Z')
      mockEvalRunFindUnique.mockResolvedValue({
        id: 'run-123',
        modelId: 'gpt-4o',
        metrics: {
          totalTests: 2,
          passedTests: 1,
          failedTests: 1,
          passRate: 0.5,
          totalCost: 0.12,
          categoryBreakdown: {
            Eligibility: {
              totalTests: 2,
              passedTests: 1,
              failedTests: 1,
              passRate: 0.5,
              averageScore: 0.5,
              averageLatencyMs: 400,
            },
          },
        },
        results: [
          {
            id: 'res-1',
            testCaseId: 'tc-1',
            input: { gpa: 3.2 },
            expected: { eligible: true },
            actual: { eligible: true },
            passed: true,
            score: 1.0,
            latencyMs: 350,
            cost: 0.06,
            createdAt,
            metadata: null,
          },
        ],
      })

      const res = await getRunDetail(new Request('http://localhost/api/evals/runs/run-123'), {
        params: Promise.resolve({ runId: 'run-123' }),
      })
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.report.id).toBe('run-123')
      expect(body.report.metrics.passedTests).toBe(1)
      expect(body.results).toHaveLength(1)
      expect(body.results[0]).toMatchObject({
        testCaseId: 'tc-1',
        score: { passed: true, score: 1.0 },
        metadata: { modelId: 'gpt-4o', latency: 350, cost: 0.06 },
      })
    })
  })

  describe('GET /api/evals/trends', () => {
    it('queries Prisma runs within days window, respects datasetId, and aggregates daily metrics', async () => {
      mockEvalRunFindMany.mockResolvedValue([
        {
          id: 'r1',
          createdAt: new Date('2026-04-10T08:00:00.000Z'),
          metrics: { accuracy: 0.9, passRate: 0.88, avgLatencyMs: 500, totalCost: 0.2 },
        },
        {
          id: 'r2',
          createdAt: new Date('2026-04-10T16:00:00.000Z'),
          metrics: { accuracy: 0.8, passRate: 0.82, avgLatencyMs: 700, totalCost: 0.3 },
        },
      ])

      const res = await getTrends(
        new Request('http://localhost/api/evals/trends?days=14&datasetId=ds-1')
      )
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(mockEvalRunFindMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            datasetId: 'ds-1',
            status: 'completed',
          }),
          include: { metrics: true },
        })
      )
      expect(body.trends).toEqual([
        {
          date: '2026-04-10',
          accuracy: 85,
          passRate: 85,
          avgLatency: 600,
          cost: 0.5,
        },
      ])
    })
  })

  describe('GET & POST /api/evals/baselines', () => {
    it('returns Prisma evalBaseline rows enriched with evalRun metrics', async () => {
      const createdAt = new Date('2026-04-05T00:00:00.000Z')
      mockEvalBaselineFindMany.mockResolvedValue([
        {
          id: 'b-1',
          name: 'Prod v1',
          description: 'Production baseline',
          runId: 'run-1',
          datasetId: 'ds-1',
          modelId: 'gpt-4o',
          isActive: true,
          createdAt,
        },
      ])
      mockEvalRunFindMany.mockResolvedValue([
        {
          id: 'run-1',
          datasetName: 'Compliance Suite',
          metrics: { accuracy: 0.95, passRate: 0.93 },
        },
      ])

      const res = await getBaselines()
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body.baselines).toEqual([
        {
          id: 'b-1',
          name: 'Prod v1',
          description: 'Production baseline',
          runId: 'run-1',
          datasetId: 'ds-1',
          datasetName: 'Compliance Suite',
          accuracy: 0.95,
          passRate: 0.93,
          isActive: true,
          createdAt: createdAt.toISOString(),
        },
      ])
    })

    it('rejects invalid POST body with 400 Zod validation error', async () => {
      const res = await createBaseline(
        new Request('http://localhost/api/evals/baselines', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'ab' }),
        })
      )
      expect(res.status).toBe(400)
      expect(mockEvalBaselineCreate).not.toHaveBeenCalled()
    })

    it('creates a Prisma EvalBaseline row when valid and referenced run exists', async () => {
      const createdAt = new Date('2026-04-12T00:00:00.000Z')
      mockEvalRunFindUnique.mockResolvedValue({
        id: 'run-9',
        datasetId: 'ds-1',
        datasetName: 'NCAA Suite',
        modelId: 'gpt-4o',
        metrics: { accuracy: 0.92, passRate: 0.9 },
      })
      mockEvalBaselineCreate.mockResolvedValue({
        id: 'b-new',
        name: 'Release v2',
        description: 'Baseline for release v2 checks',
        runId: 'run-9',
        datasetId: 'ds-1',
        modelId: 'gpt-4o',
        isActive: true,
        createdAt,
      })

      const res = await createBaseline(
        new Request('http://localhost/api/evals/baselines', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'Release v2',
            description: 'Baseline for release v2 checks',
            runId: 'run-9',
            isActive: true,
          }),
        })
      )

      expect(res.status).toBe(201)
      const body = await res.json()
      expect(body.baseline).toMatchObject({
        id: 'b-new',
        name: 'Release v2',
        datasetName: 'NCAA Suite',
        accuracy: 0.92,
        passRate: 0.9,
      })
    })
  })
})
