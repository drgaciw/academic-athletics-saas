jest.mock('@clerk/backend', () => ({
  verifyToken: jest.fn(),
}))
jest.mock('ai', () => ({
  streamText: jest.fn(),
  generateText: jest.fn(),
  embed: jest.fn(),
  embedMany: jest.fn(),
  tool: jest.fn((def: unknown) => def),
}))
jest.mock('@aah/database', () => ({
  prisma: {},
}))
jest.mock('@aah/ai', () => ({}))

import { verifyToken } from '@clerk/backend'
import { aiServiceEnvSchema, userServiceEnvSchema, advisingServiceEnvSchema } from '@aah/config/env'

const baseEnv = {
  DATABASE_URL: 'postgresql://localhost:5432/aah',
  CLERK_SECRET_KEY: 'sk_test_placeholder',
  JWT_SECRET: 'a'.repeat(32),
  ENCRYPTION_KEY: 'b'.repeat(32),
  AI_SERVICE_URL: 'http://localhost:3007',
}

describe('Service env defaults and AI optional-for-health keys', () => {
  it('uses non-colliding default ports for user (3011) and advising (3012) services', () => {
    expect(userServiceEnvSchema.parse(baseEnv).PORT).toBe(3011)
    expect(advisingServiceEnvSchema.parse(baseEnv).PORT).toBe(3012)
  })

  it('allows aiServiceEnvSchema to boot without OPENAI_API_KEY or ANTHROPIC_API_KEY', () => {
    const parsed = aiServiceEnvSchema.parse(baseEnv)
    expect(parsed.PORT).toBe(3007)
    expect(parsed.OPENAI_API_KEY).toBeUndefined()
    expect(parsed.ANTHROPIC_API_KEY).toBeUndefined()
  })

  it('serves /health 200, fails closed with 401 unauthenticated, and 503 authenticated on /api/ai/* when no AI provider key is set', async () => {
    const savedOpenAI = process.env.OPENAI_API_KEY
    const savedAnthropic = process.env.ANTHROPIC_API_KEY
    delete process.env.OPENAI_API_KEY
    delete process.env.ANTHROPIC_API_KEY
    Object.assign(process.env, baseEnv)
    ;(verifyToken as jest.Mock).mockResolvedValue({
      sub: 'clerk_user_1',
      email: 'user@example.com',
      metadata: { userId: 'user-1', role: 'STUDENT_ATHLETE' },
    })

    try {
      const { default: app } = await import('../index')
      const health = await app.request('/health')
      expect(health.status).toBe(200)

      const unauthChat = await app.request('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [] }),
      })
      expect(unauthChat.status).toBe(401)
      const unauthBody = await unauthChat.json()
      expect(unauthBody.error?.code).toBe('MISSING_TOKEN')

      const chat = await app.request('/api/ai/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer valid-token',
        },
        body: JSON.stringify({ messages: [] }),
      })
      expect(chat.status).toBe(503)
      const body = await chat.json()
      expect(body.error?.code).toBe('AI_PROVIDER_NOT_CONFIGURED')
    } finally {
      if (savedOpenAI !== undefined) process.env.OPENAI_API_KEY = savedOpenAI
      if (savedAnthropic !== undefined) process.env.ANTHROPIC_API_KEY = savedAnthropic
    }
  })
})
