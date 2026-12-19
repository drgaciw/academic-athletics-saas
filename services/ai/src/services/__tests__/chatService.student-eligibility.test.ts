jest.mock('@ai-sdk/openai', () => ({
  openai: jest.fn(),
}))

jest.mock('@ai-sdk/anthropic', () => ({
  anthropic: jest.fn(),
}))

import { generateText, streamText } from 'ai'
import { ChatService } from '../chatService'
import { loadStudentEligibilityGate, resolveDbUserId } from '../studentEligibilityContext'
import { ragPipeline } from '../ragPipeline'
import { AI_CONFIG } from '../../config'

jest.mock('ai', () => ({
  generateText: jest.fn(),
  streamText: jest.fn(),
}))

jest.mock('../ragPipeline', () => ({
  ragPipeline: {
    query: jest.fn(),
  },
}))

jest.mock('../studentEligibilityContext', () => ({
  resolveDbUserId: jest.fn(),
  loadStudentEligibilityGate: jest.fn(),
}))

jest.mock('@aah/database', () => ({
  prisma: {
    conversation: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    message: {
      findMany: jest.fn(),
      create: jest.fn(),
    },
  },
}))

const { prisma } = jest.requireMock('@aah/database') as {
  prisma: {
    conversation: {
      findUnique: jest.Mock
      findFirst: jest.Mock
      create: jest.Mock
      update: jest.Mock
    }
    message: {
      findMany: jest.Mock
      create: jest.Mock
    }
  }
}

const mockGenerateText = generateText as jest.MockedFunction<typeof generateText>
const mockStreamText = streamText as jest.MockedFunction<typeof streamText>
const mockRagQuery = ragPipeline.query as jest.Mock
const mockResolveDbUserId = resolveDbUserId as jest.MockedFunction<typeof resolveDbUserId>
const mockLoadGate = loadStudentEligibilityGate as jest.MockedFunction<typeof loadStudentEligibilityGate>

describe('ChatService student eligibility (PRD v2.2)', () => {
  const service = new ChatService()

  beforeEach(() => {
    jest.clearAllMocks()
    mockResolveDbUserId.mockResolvedValue('db-student-1')
    prisma.conversation.findUnique.mockResolvedValue(null)
    prisma.conversation.findFirst.mockResolvedValue({ id: 'conv-1', userId: 'db-student-1' })
    prisma.conversation.create.mockResolvedValue({ id: 'conv-1', userId: 'db-student-1' })
    prisma.conversation.update.mockResolvedValue({})
    prisma.message.findMany.mockResolvedValue([])
    prisma.message.create.mockResolvedValue({ id: 'msg-1' })
    mockRagQuery.mockResolvedValue({ sources: [], validation: { valid: true } })
    mockGenerateText.mockResolvedValue({
      text: 'Placeholder model output.',
      usage: { inputTokens: 10, outputTokens: 20, totalTokens: 30 },
    } as Awaited<ReturnType<typeof generateText>>)
  })

  it('STUDENT + missing GPA snapshot: response avoids definitive verdict and references data gaps', async () => {
    mockLoadGate.mockResolvedValue({
      hasRecordedComplianceReview: false,
      snapshotLines: [
        'Data gaps to highlight: cumulative GPA not on file.',
        'No compliance-reviewed eligibility record found yet for recent terms.',
      ],
    })
    mockGenerateText.mockResolvedValue({
      text: 'You are eligible to compete next semester based on your file.',
      usage: { inputTokens: 10, outputTokens: 20, totalTokens: 30 },
    } as Awaited<ReturnType<typeof generateText>>)

    const result = await service.chatSync('clerk-student', 'Am I eligible for NCAA competition?', {
      userRole: 'STUDENT',
    })

    const lower = result.response.toLowerCase()
    expect(lower).not.toMatch(/\byou are eligible\b/)
    expect(lower).not.toMatch(/\bcleared to compete\b/)
    expect(result.response).toMatch(/preliminary decision support|compliance office/i)
    expect(mockLoadGate).toHaveBeenCalledWith('db-student-1')
  })

  it('STUDENT + zero RAG sources: system guidance stresses uncertainty and compliance escalation', async () => {
    mockLoadGate.mockResolvedValue({
      hasRecordedComplianceReview: false,
      snapshotLines: ['Data gaps to highlight: cumulative GPA not on file.'],
    })
    mockRagQuery.mockResolvedValue({ sources: [], validation: { valid: false } })
    mockGenerateText.mockImplementation(async (opts) => {
      const system = opts.messages?.find((m) => m.role === 'system')
      const systemText =
        typeof system?.content === 'string' ? system.content : String(system?.content ?? '')
      expect(systemText).toMatch(/no relevant policy sources were retrieved/i)
      expect(systemText).toMatch(/compliance staff|athletics compliance/i)
      return {
        text: 'I cannot confirm eligibility without more information.',
        usage: { inputTokens: 5, outputTokens: 10, totalTokens: 15 },
      } as Awaited<ReturnType<typeof generateText>>
    })

    await service.chatSync('clerk-student', 'Am I eligible under NCAA rules?', {
      userRole: 'STUDENT',
    })
  })

  it('STUDENT: forbidden model phrasing is rewritten before returning to client', async () => {
    mockLoadGate.mockResolvedValue({
      hasRecordedComplianceReview: false,
      snapshotLines: [],
    })
    mockGenerateText.mockResolvedValue({
      text: 'Great news — you are cleared to compete this term!',
      usage: { inputTokens: 10, outputTokens: 20, totalTokens: 30 },
    } as Awaited<ReturnType<typeof generateText>>)

    const result = await service.chatSync('clerk-student', 'Can I still play after changing my schedule?', {
      userRole: 'STUDENT',
    })

    expect(result.response.toLowerCase()).not.toContain('cleared to compete')
    expect(result.response).toContain('preliminary decision support')
  })

  it('STUDENT: natural play-status questions get preliminary guidance and guarded output', async () => {
    mockLoadGate.mockResolvedValue({
      hasRecordedComplianceReview: false,
      snapshotLines: ['No compliance-reviewed eligibility record found yet for recent terms.'],
    })
    mockGenerateText.mockImplementation(async (opts) => {
      const system = opts.messages?.find((m) => m.role === 'system')
      const systemText =
        typeof system?.content === 'string' ? system.content : String(system?.content ?? '')
      expect(systemText).toMatch(/preliminary/i)
      expect(systemText).toMatch(/compliance staff|athletics compliance/i)
      return {
        text: 'Yes, you are approved to compete this season and you can play right away.',
        usage: { inputTokens: 10, outputTokens: 20, totalTokens: 30 },
      } as Awaited<ReturnType<typeof generateText>>
    })

    const result = await service.chatSync(
      'clerk-student',
      'Am I still authorized to compete after changing my schedule?',
      {
        userRole: 'STUDENT',
      }
    )

    expect(result.response.toLowerCase()).not.toContain('you are approved to compete')
    expect(result.response.toLowerCase()).not.toContain('you can play')
    expect(result.response).toContain('preliminary decision support')
    expect(mockLoadGate).toHaveBeenCalledWith('db-student-1')
  })

  it('COACH: does not apply student forbidden-phrase guard', async () => {
    mockLoadGate.mockResolvedValue({
      hasRecordedComplianceReview: false,
      snapshotLines: [],
    })
    const coachText = 'You are eligible to compete this term per our review.'
    mockGenerateText.mockResolvedValue({
      text: coachText,
      usage: { inputTokens: 10, outputTokens: 20, totalTokens: 30 },
    } as Awaited<ReturnType<typeof generateText>>)

    const result = await service.chatSync('coach-1', 'Summarize eligibility for the roster.', {
      userRole: 'COACH',
    })

    expect(result.response).toBe(coachText)
    expect(mockLoadGate).not.toHaveBeenCalled()
  })

  it('returns no history when the conversation is owned by another user', async () => {
    mockResolveDbUserId.mockResolvedValue('db-student-2')
    prisma.conversation.findFirst.mockResolvedValue(null)

    const history = await service.getConversationHistoryForUser('conv-1', 'clerk-student-2')

    expect(history).toBeNull()
    expect(prisma.conversation.findFirst).toHaveBeenCalledWith({
      where: {
        id: 'conv-1',
        userId: 'db-student-2',
        status: 'active',
      },
      select: { id: true },
    })
    expect(prisma.message.findMany).not.toHaveBeenCalled()
  })

  it('STUDENT_ATHLETE in chat(): buffers response with generateText (no live streamText) and runs eligibility guard', async () => {
    mockLoadGate.mockResolvedValue({
      hasRecordedComplianceReview: false,
      snapshotLines: ['No compliance-reviewed eligibility record found yet for recent terms.'],
    })
    mockGenerateText.mockResolvedValue({
      text: 'You are eligible to compete this fall!',
      usage: { inputTokens: 10, outputTokens: 15, totalTokens: 25 },
    } as Awaited<ReturnType<typeof generateText>>)

    const result = await service.chat('clerk-student', 'Am I eligible to play this fall?', {
      userRole: 'STUDENT_ATHLETE',
    })

    expect(mockGenerateText).toHaveBeenCalledTimes(1)
    expect(mockStreamText).not.toHaveBeenCalled()
    expect(mockLoadGate).toHaveBeenCalledWith('db-student-1')

    const reader = result.stream.getReader()
    const decoder = new TextDecoder()
    let streamed = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      streamed += decoder.decode(value, { stream: true })
    }
    expect(streamed.toLowerCase()).not.toMatch(/\byou are eligible\b/)
    expect(streamed).toContain('preliminary decision support')
  })

  it('STUDENT_ATHLETE in chatSync(): applies student eligibility guard and preliminary disclaimer', async () => {
    mockLoadGate.mockResolvedValue({
      hasRecordedComplianceReview: false,
      snapshotLines: [],
    })
    mockGenerateText.mockResolvedValue({
      text: 'You are cleared to compete next week.',
      usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 },
    } as Awaited<ReturnType<typeof generateText>>)

    const result = await service.chatSync('clerk-student', 'Am I eligible to compete?', {
      userRole: ' student_athlete ',
    })

    expect(result.response.toLowerCase()).not.toContain('cleared to compete')
    expect(result.response).toContain('preliminary decision support')
    expect(mockLoadGate).toHaveBeenCalledWith('db-student-1')
  })

  it('chatSync(): enforces maxMessageLength parity with chat()', async () => {
    const oversized = 'a'.repeat(AI_CONFIG.security.maxMessageLength + 1)

    await expect(
      service.chatSync('clerk-student', oversized, { userRole: 'COACH' })
    ).rejects.toThrow(/Message too long/i)
    expect(mockGenerateText).not.toHaveBeenCalled()
    expect(prisma.message.create).not.toHaveBeenCalled()
  })

  it('chatSync(): updates conversation title on first message (parity with chat())', async () => {
    prisma.conversation.findUnique.mockResolvedValue({
      id: 'conv-1',
      userId: 'db-student-1',
      title: null,
    })

    await service.chatSync('clerk-student', 'Help me plan my Fall 2026 schedule', {
      userRole: 'COACH',
    })

    expect(prisma.conversation.update).toHaveBeenCalledWith({
      where: { id: 'conv-1' },
      data: { title: 'Help me plan my Fall 2026 schedule' },
    })
  })
})
