import { Hono } from 'hono'

const mockTrigger = jest.fn().mockResolvedValue({})
const mockAuthorizeChannel = jest.fn().mockReturnValue({ auth: 'sig:123' })

jest.mock('pusher', () => {
  return jest.fn().mockImplementation(() => ({
    trigger: (...args: unknown[]) => mockTrigger(...args),
    authorizeChannel: (...args: unknown[]) => mockAuthorizeChannel(...args),
  }))
})

const mockUser = { userId: 'u-stu-1', clerkId: 'clk-stu-1', role: 'STUDENT_ATHLETE' }

jest.mock('@aah/auth', () => ({
  getUser: () => mockUser,
}))

import riskRoutes from '../routes/risk'
import pusherRoutes from '../routes/pusher'
import {
  resetPusherInstance,
  sendAlertNotification,
  sendInterventionUpdate,
  sendProgressReportNotification,
} from '../lib/pusher'
import { calculateTrend } from '../lib/thresholds'

describe('Monitoring Round 5: risk-to-AI, private Pusher channels, and thresholds', () => {
  const originalEnv = { ...process.env }
  const originalFetch = global.fetch

  beforeEach(() => {
    jest.clearAllMocks()
    process.env = { ...originalEnv }
    mockUser.userId = 'u-stu-1'
    mockUser.clerkId = 'clk-stu-1'
    mockUser.role = 'STUDENT_ATHLETE'
    resetPusherInstance()
  })

  afterAll(() => {
    process.env = originalEnv
    global.fetch = originalFetch
  })

  it('normalizes bare-origin AI_SERVICE_URL, forwards Authorization/X-Correlation-ID, and scales 0..1 riskScore to 0..100', async () => {
    process.env.AI_SERVICE_URL = 'http://localhost:3007'
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: {
          riskScore: 0.85,
          factors: [{ factor: 'Low GPA', weight: 0.6 }],
          recommendations: [{ priority: 'HIGH', action: 'Assign tutor' }],
        },
      }),
    }) as typeof fetch

    const app = new Hono()
    app.route('/risk', riskRoutes)

    const res = await app.request('/risk', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test-jwt',
        'X-Correlation-ID': 'corr-42',
      },
      body: JSON.stringify({ studentId: 'SA001', includeRecommendations: true }),
    })

    expect(res.status).toBe(200)
    expect(global.fetch).toHaveBeenCalledWith(
      'http://localhost:3007/api/ai/predict/risk',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer test-jwt',
          'X-Correlation-ID': 'corr-42',
        }),
      })
    )
    const body = (await res.json()) as {
      data: { riskScore: number; riskLevel: string; recommendations: string[] }
    }
    expect(body.data.riskScore).toBe(85)
    expect(body.data.riskLevel).toBe('CRITICAL')
    expect(body.data.recommendations).toEqual(['Assign tutor'])
  })

  it('rejects empty or >50 studentIds on batch risk assessment', async () => {
    const app = new Hono()
    app.route('/risk', riskRoutes)

    const empty = await app.request('/risk/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ studentIds: [] }),
    })
    expect(empty.status).toBe(400)

    const tooMany = await app.request('/risk/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ studentIds: Array.from({ length: 51 }, (_, i) => `s-${i}`) }),
    })
    expect(tooMany.status).toBe(400)
  })

  it('skips Pusher cleanly when env vars are missing and uses private- channels when configured', async () => {
    delete process.env.PUSHER_APP_ID
    delete process.env.PUSHER_KEY
    delete process.env.PUSHER_SECRET

    expect(
      await sendAlertNotification('SA001', {
        id: 'a1',
        type: 'GPA',
        severity: 'CRITICAL',
        title: 'Low GPA',
        message: 'Below 2.0',
      })
    ).toEqual({ success: false, skipped: true })
    expect(mockTrigger).not.toHaveBeenCalled()

    process.env.PUSHER_APP_ID = 'app'
    process.env.PUSHER_KEY = 'key'
    process.env.PUSHER_SECRET = 'sec'

    await sendAlertNotification('SA001', {
      id: 'a1',
      type: 'GPA',
      severity: 'CRITICAL',
      title: 'Low GPA',
      message: 'Below 2.0',
    })
    await sendInterventionUpdate('SA001', {
      id: 'i1',
      planType: 'TUTORING',
      status: 'ACTIVE',
      title: 'Math help',
    })
    await sendProgressReportNotification('SA001', {
      id: 'r1',
      courseName: 'CALC 101',
      currentGrade: 'D',
      concerns: ['attendance'],
    })

    expect(mockTrigger).toHaveBeenCalledWith('private-student-SA001', 'alert', expect.any(Object))
    expect(mockTrigger).toHaveBeenCalledWith('private-alerts-priority', 'new-alert', expect.any(Object))
    expect(mockTrigger).toHaveBeenCalledWith('private-student-SA001', 'intervention-update', expect.any(Object))
    expect(mockTrigger).toHaveBeenCalledWith('private-student-SA001', 'progress-report', expect.any(Object))
  })

  it('authorizes private Pusher channels strictly by role and student ownership', async () => {
    process.env.PUSHER_APP_ID = 'app'
    process.env.PUSHER_KEY = 'key'
    process.env.PUSHER_SECRET = 'sec'

    const app = new Hono()
    app.route('/pusher', pusherRoutes)

    const otherStu = await app.request('/pusher/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ socket_id: '1.2', channel_name: 'private-student-other' }),
    })
    expect(otherStu.status).toBe(403)

    const priorityStu = await app.request('/pusher/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ socket_id: '1.2', channel_name: 'private-alerts-priority' }),
    })
    expect(priorityStu.status).toBe(403)

    const ownStu = await app.request('/pusher/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ socket_id: '1.2', channel_name: 'private-student-u-stu-1' }),
    })
    expect(ownStu.status).toBe(200)

    mockUser.role = 'COMPLIANCE'
    const staffPriority = await app.request('/pusher/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ socket_id: '1.2', channel_name: 'private-alerts-priority' }),
    })
    expect(staffPriority.status).toBe(200)
  })

  it('guards calculateTrend against division by zero', () => {
    expect(calculateTrend(0, 0)).toBe('STABLE')
    expect(calculateTrend(5, 0)).toBe('IMPROVING')
    expect(calculateTrend(-2, 0)).toBe('DECLINING')
  })
})
