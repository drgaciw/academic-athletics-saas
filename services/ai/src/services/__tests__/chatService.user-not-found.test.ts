const mockUserFindUnique = jest.fn()
const mockConversationCreate = jest.fn()

jest.mock('@aah/database', () => ({
  prisma: {
    user: {
      findUnique: (...args: unknown[]) => mockUserFindUnique(...args),
    },
    conversation: {
      findUnique: jest.fn(),
      create: (...args: unknown[]) => mockConversationCreate(...args),
    },
  },
}))

jest.mock('@ai-sdk/openai', () => ({ openai: jest.fn() }))
jest.mock('@ai-sdk/anthropic', () => ({ anthropic: jest.fn() }))
jest.mock('ai', () => ({ streamText: jest.fn(), generateText: jest.fn() }))
jest.mock('../ragPipeline', () => ({ ragPipeline: {} }))

import { ChatService, UserNotFoundError } from '../chatService'

describe('ChatService missing user handling', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('throws UserNotFoundError (404) instead of hitting Prisma FK violation when user does not exist', async () => {
    mockUserFindUnique.mockResolvedValue(null)

    const service = new ChatService()
    await expect(service.getOrCreateConversation('nonexistent-user')).rejects.toBeInstanceOf(
      UserNotFoundError
    )
    expect(mockConversationCreate).not.toHaveBeenCalled()
  })
})
