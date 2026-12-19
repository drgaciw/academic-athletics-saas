// Risk assessment route - integrates with AI Service
import { Hono } from 'hono'
import { z } from 'zod'
import { RiskAssessmentResponse } from '../types'

const app = new Hono()

function buildAiPredictUrl(): string {
  const raw = process.env.AI_SERVICE_URL?.trim() || 'http://localhost:3007'
  const stripped = raw.replace(/\/+$/, '')
  if (stripped.endsWith('/api/ai')) {
    return `${stripped}/predict/risk`
  }
  return `${stripped}/api/ai/predict/risk`
}

function normalizeRiskScore(rawScore: number | undefined): number {
  if (typeof rawScore !== 'number' || !Number.isFinite(rawScore)) return 0
  if (rawScore >= 0 && rawScore <= 1) return Math.round(rawScore * 100)
  return Math.max(0, Math.min(100, Math.round(rawScore)))
}

function normalizeRecommendations(
  recs: Array<string | { action?: string; priority?: string }> | undefined
): string[] | undefined {
  if (!recs) return undefined
  return recs
    .map((item) => (typeof item === 'string' ? item : item?.action ?? ''))
    .filter(Boolean)
}

function buildForwardHeaders(c: { req: { header: (name: string) => string | undefined } }): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const auth = c.req.header('Authorization')
  const correlationId = c.req.header('X-Correlation-ID')
  if (auth) headers['Authorization'] = auth
  if (correlationId) headers['X-Correlation-ID'] = correlationId
  return headers
}

// POST /api/monitoring/risk-assessment
app.post('/', async (c) => {
  try {
    const body = await c.req.json()

    const schema = z.object({
      studentId: z.string().min(1),
      includeRecommendations: z.boolean().optional().default(true),
    })

    const validated = schema.parse(body)
    const predictUrl = buildAiPredictUrl()

    const response = await fetch(predictUrl, {
      method: 'POST',
      headers: buildForwardHeaders(c),
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify({
        studentId: validated.studentId,
        includeRecommendations: validated.includeRecommendations,
      }),
    })

    if (!response.ok) {
      return c.json(
        {
          error: {
            code: response.status === 401 || response.status === 403 ? 'AI_AUTH_ERROR' : 'AI_SERVICE_ERROR',
            message: `AI Service returned status ${response.status}`,
            timestamp: new Date().toISOString(),
          },
        },
        response.status >= 400 && response.status < 600 ? (response.status as any) : 502
      )
    }

    const json = (await response.json()) as {
      data?: {
        riskScore?: number
        confidence?: number
        factors?: RiskAssessmentResponse['factors']
        recommendations?: Array<string | { action?: string; priority?: string }>
      }
      riskScore?: number
      confidence?: number
      factors?: RiskAssessmentResponse['factors']
      recommendations?: Array<string | { action?: string; priority?: string }>
    }

    const aiResult = json.data ?? json
    const normalizedScore = normalizeRiskScore(aiResult.riskScore)

    const riskAssessment: RiskAssessmentResponse = {
      studentId: validated.studentId,
      riskScore: normalizedScore,
      riskLevel: determineRiskLevel(normalizedScore),
      confidence: aiResult.confidence ?? 0,
      factors: aiResult.factors ?? [],
      recommendations: validated.includeRecommendations
        ? normalizeRecommendations(aiResult.recommendations)
        : undefined,
      generatedAt: new Date().toISOString(),
    }

    return c.json({
      success: true,
      data: riskAssessment,
    })
  } catch (error: any) {
    if (error instanceof SyntaxError) throw error
    console.error('Error performing risk assessment:', error)

    if (error.name === 'ZodError') {
      return c.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid input data',
            details: error.issues,
            timestamp: new Date().toISOString(),
          },
        },
        400
      )
    }

    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      return c.json(
        {
          error: {
            code: 'AI_SERVICE_TIMEOUT',
            message: 'AI Service request timed out',
            timestamp: new Date().toISOString(),
          },
        },
        504
      )
    }

    if (String(error?.message || '').includes('fetch')) {
      return c.json(
        {
          error: {
            code: 'AI_SERVICE_UNAVAILABLE',
            message:
              'AI Service is currently unavailable. Please try again later.',
            timestamp: new Date().toISOString(),
          },
        },
        503
      )
    }

    return c.json(
      {
        error: {
          code: 'RISK_ASSESSMENT_ERROR',
          message: error.message || 'Failed to perform risk assessment',
          timestamp: new Date().toISOString(),
        },
      },
      500
    )
  }
})

// POST /api/monitoring/risk-assessment/batch
app.post('/batch', async (c) => {
  try {
    const body = await c.req.json()

    const schema = z.object({
      studentIds: z.array(z.string().min(1)).min(1).max(50),
      includeRecommendations: z.boolean().optional().default(false),
    })

    const validated = schema.parse(body)
    const predictUrl = buildAiPredictUrl()
    const forwardHeaders = buildForwardHeaders(c)

    const assessments = await Promise.all(
      validated.studentIds.map(async (studentId) => {
        try {
          const response = await fetch(predictUrl, {
            method: 'POST',
            headers: forwardHeaders,
            signal: AbortSignal.timeout(30_000),
            body: JSON.stringify({
              studentId,
              includeRecommendations: validated.includeRecommendations,
            }),
          })

          if (!response.ok) {
            return {
              studentId,
              error: `AI Service returned status ${response.status}`,
            }
          }

          const json = (await response.json()) as {
            data?: {
              riskScore?: number
              confidence?: number
              factors?: RiskAssessmentResponse['factors']
              recommendations?: Array<string | { action?: string; priority?: string }>
            }
            riskScore?: number
            confidence?: number
            factors?: RiskAssessmentResponse['factors']
            recommendations?: Array<string | { action?: string; priority?: string }>
          }

          const aiResult = json.data ?? json
          const normalizedScore = normalizeRiskScore(aiResult.riskScore)

          return {
            studentId,
            riskScore: normalizedScore,
            riskLevel: determineRiskLevel(normalizedScore),
            confidence: aiResult.confidence ?? 0,
            factors: aiResult.factors ?? [],
            recommendations: validated.includeRecommendations
              ? normalizeRecommendations(aiResult.recommendations)
              : undefined,
            generatedAt: new Date().toISOString(),
          }
        } catch (error: any) {
          return {
            studentId,
            error: error.message,
          }
        }
      })
    )

    const successful = assessments.filter((a) => !('error' in a))
    const failed = assessments.filter((a) => 'error' in a)

    return c.json({
      success: true,
      data: {
        total: validated.studentIds.length,
        successful: successful.length,
        failed: failed.length,
        assessments: successful,
        errors: failed,
      },
    })
  } catch (error: any) {
    if (error instanceof SyntaxError) throw error
    console.error('Error performing batch risk assessment:', error)

    if (error.name === 'ZodError') {
      return c.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid input data',
            details: error.issues,
            timestamp: new Date().toISOString(),
          },
        },
        400
      )
    }

    return c.json(
      {
        error: {
          code: 'BATCH_ASSESSMENT_ERROR',
          message: error.message || 'Failed to perform batch risk assessment',
          timestamp: new Date().toISOString(),
        },
      },
      500
    )
  }
})

function determineRiskLevel(
  score: number
): 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' {
  if (score >= 75) return 'CRITICAL'
  if (score >= 50) return 'HIGH'
  if (score >= 25) return 'MEDIUM'
  return 'LOW'
}

export default app
