const mockAuth = jest.fn()
const mockUserFindUnique = jest.fn()
const mockChangeFindUnique = jest.fn()
const mockAckUpsert = jest.fn()
const mockRevalidatePath = jest.fn()

jest.mock('@clerk/nextjs/server', () => ({
  auth: () => mockAuth(),
}))

jest.mock('@aah/database', () => ({
  prisma: {
    user: { findUnique: (...args: unknown[]) => mockUserFindUnique(...args) },
    regulationChange: { findUnique: (...args: unknown[]) => mockChangeFindUnique(...args) },
    regulationAcknowledgement: { upsert: (...args: unknown[]) => mockAckUpsert(...args) },
  },
}))

jest.mock('next/cache', () => ({
  revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args),
}))

import { acknowledgeRegulationChange } from '../actions'

describe('acknowledgeRegulationChange server action', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockAuth.mockResolvedValue({ userId: 'clerk_comp_1' })
    mockUserFindUnique.mockResolvedValue({ id: 'db_comp_1', role: 'COMPLIANCE' })
    mockChangeFindUnique.mockResolvedValue({ id: 'chg_1' })
  })

  it('rejects empty or whitespace-only changeId without querying DB', async () => {
    const res = await acknowledgeRegulationChange('   ')
    expect(res.ok).toBe(false)
    expect(mockChangeFindUnique).not.toHaveBeenCalled()
  })

  it('catches Prisma errors cleanly and returns ok: false instead of throwing', async () => {
    mockAckUpsert.mockRejectedValueOnce(new Error('DB connection lost'))
    const res = await acknowledgeRegulationChange('chg_1', 'Reviewed')
    expect(res).toEqual({ ok: false, error: 'Failed to save acknowledgement' })
  })

  it('upserts acknowledgement and revalidates paths for COMPLIANCE user', async () => {
    mockAckUpsert.mockResolvedValueOnce({ id: 'ack_1' })
    const res = await acknowledgeRegulationChange('chg_1', 'Reviewed by compliance')
    expect(res).toEqual({ ok: true })
    expect(mockRevalidatePath).toHaveBeenCalledWith('/compliance')
    expect(mockRevalidatePath).toHaveBeenCalledWith('/compliance/changes/chg_1')
  })
})
