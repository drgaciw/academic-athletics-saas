jest.mock('ai', () => ({
  generateText: jest.fn(),
}))

jest.mock('../../utils/modelProvider', () => ({
  getLanguageModel: jest.fn(),
}))

jest.mock('@aah/database', () => ({
  prisma: {
    studentProfile: {
      findUnique: jest.fn(),
    },
    predictionModel: {
      findFirst: jest.fn(),
    },
    studentPrediction: {
      create: jest.fn(),
    },
  },
}))

import { PredictiveAnalyticsService } from '../predictiveAnalytics'

const { prisma } = jest.requireMock('@aah/database') as {
  prisma: {
    studentProfile: { findUnique: jest.Mock }
    predictionModel: { findFirst: jest.Mock }
    studentPrediction: { create: jest.Mock }
  }
}

describe('PredictiveAnalyticsService', () => {
  const service = new PredictiveAnalyticsService()

  beforeEach(() => {
    jest.clearAllMocks()
    prisma.predictionModel.findFirst.mockResolvedValue(null)
  })

  function baseProfile(overrides: Record<string, unknown> = {}) {
    return {
      userId: 'user-1',
      studentId: 'stu-1',
      sport: 'Basketball',
      gpa: 3.4,
      creditHours: 15,
      eligibilityStatus: 'ELIGIBLE',
      academicStanding: 'GOOD_STANDING',
      complianceRecords: [],
      performanceMetrics: [],
      alerts: [],
      progressReports: [],
      ...overrides,
    }
  }

  it('computes attendance risk from PerformanceMetric metricType === ATTENDANCE using value average', async () => {
    prisma.studentProfile.findUnique.mockResolvedValue(
      baseProfile({
        performanceMetrics: [
          { metricType: 'GPA', value: 3.4 },
          { metricType: 'ATTENDANCE', value: 65 },
          { metricType: 'ATTENDANCE', value: 71 },
          { metricType: 'STUDY_HOURS', value: 10 },
        ],
      })
    )

    const result = await service.predictRisk('stu-1', { includeRecommendations: false })

    const attendanceFactor = result.factors.find((f) => f.category === 'attendance')
    expect(attendanceFactor).toBeDefined()
    expect(attendanceFactor?.trend).toBe('declining') // avg 68 < 70
  })

  it('does not falsely flag low attendance when only non-ATTENDANCE PerformanceMetrics exist', async () => {
    prisma.studentProfile.findUnique.mockResolvedValue(
      baseProfile({
        performanceMetrics: [
          { metricType: 'GPA', value: 3.5 },
          { metricType: 'STUDY_HOURS', value: 8 },
        ],
      })
    )

    const result = await service.predictRisk('stu-1', { includeRecommendations: false })

    expect(result.factors.find((f) => f.category === 'attendance')).toBeUndefined()
  })

  it('flags negative progress reports based on concerns or failing currentGrade (D/F/U)', async () => {
    prisma.studentProfile.findUnique.mockResolvedValue(
      baseProfile({
        progressReports: [
          { currentGrade: 'A', concerns: [] },
          { currentGrade: 'B+', concerns: ['Frequent tardiness'] },
          { currentGrade: 'D-', concerns: [] },
          { currentGrade: 'F', concerns: [] },
          { currentGrade: 'U', concerns: [] },
        ],
      })
    )

    const result = await service.predictRisk('stu-1', { includeRecommendations: false })

    const reportFactor = result.factors.find((f) => f.factor === 'Negative progress reports')
    expect(reportFactor).toBeDefined()
    // 4 negative reports -> min(4 * 0.15, 0.7) = 0.6
    expect(reportFactor?.impact).toBeCloseTo(0.6, 5)
  })

  it('treats eligibilityStatus === INELIGIBLE as high/critical compliance risk alongside AT_RISK', async () => {
    prisma.studentProfile.findUnique.mockResolvedValue(
      baseProfile({
        eligibilityStatus: 'INELIGIBLE',
      })
    )

    const result = await service.predictRisk('stu-1', { includeRecommendations: false })

    const complianceFactor = result.factors.find((f) => f.category === 'compliance')
    expect(complianceFactor).toBeDefined()
    expect(complianceFactor?.impact).toBeGreaterThanOrEqual(0.9)
    expect(['high', 'critical']).toContain(result.overallRisk)
  })
})
