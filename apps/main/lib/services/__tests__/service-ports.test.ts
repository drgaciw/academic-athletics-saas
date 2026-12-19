import { getServiceUrl } from '../serviceClient'

describe('getServiceUrl default local dev ports align with @aah/config/env', () => {
  const saved = { ...process.env }

  beforeEach(() => {
    delete process.env.VERCEL_URL
    delete process.env.USER_SERVICE_URL
    delete process.env.ADVISING_SERVICE_URL
    delete process.env.COMPLIANCE_SERVICE_URL
  })

  afterEach(() => {
    process.env = { ...saved }
  })

  it('resolves non-colliding default ports matching packages/config/env/index.ts', () => {
    expect(getServiceUrl('user')).toBe('http://localhost:3011')
    expect(getServiceUrl('advising')).toBe('http://localhost:3012')
    expect(getServiceUrl('compliance')).toBe('http://localhost:3003')
  })
})
