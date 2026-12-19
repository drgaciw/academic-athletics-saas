const mockFindFirst = jest.fn()
const mockFindMany = jest.fn()

jest.mock('@aah/database', () => ({
  prisma: {
    conversation: {
      findFirst: (...args: unknown[]) => mockFindFirst(...args),
    },
    message: {
      findMany: (...args: unknown[]) => mockFindMany(...args),
    },
  },
}))

jest.mock('@ai-sdk/openai', () => ({ openai: jest.fn() }))
jest.mock('@ai-sdk/anthropic', () => ({ anthropic: jest.fn() }))
jest.mock('ai', () => ({ streamText: jest.fn(), generateText: jest.fn() }))
jest.mock('../ragPipeline', () => ({ ragPipeline: {} }))

import { ChatService } from '../chatService'
import { encryptConversation } from '../../utils/security'

describe('ChatService.getConversationHistory decryption', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('decrypts v2 encrypted message contents instead of returning ciphertext', async () => {
    const plaintext = 'Can you explain the 6-credit hour rule?'
    const encrypted = encryptConversation(plaintext)
    expect(encrypted.startsWith('v2:')).toBe(true)

    mockFindFirst.mockResolvedValueOnce({ id: 'conv-1' })
    mockFindMany.mockResolvedValueOnce([
      { role: 'user', content: encrypted, timestamp: new Date() },
    ])

    const service = new ChatService()
    const history = await service.getConversationHistory('user-1', 'conv-1')

    expect(history).toHaveLength(1)
    expect(history[0].content).toBe(plaintext)
    expect(history[0].content).not.toContain('v2:')
  })
})
