import { NextRequest } from 'next/server'
import { logRequest } from '../logging'

describe('logRequest header redaction', () => {
  it('redacts authorization, cookie, and cron secret headers before logging', () => {
    const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => {})
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {})

    try {
      const req = new NextRequest('http://localhost:3000/api/compliance/status/stu-1', {
        headers: {
          authorization: 'Bearer super-secret-jwt-token',
          cookie: '__session=super-secret-cookie',
          'x-regulation-cron-secret': 'cron-secret-value',
          'user-agent': 'uat-test-agent',
        },
      })

      logRequest(req)

      const logged = [...infoSpy.mock.calls, ...logSpy.mock.calls]
        .map((args) => args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '))
        .join('\n')

      expect(logged).not.toContain('super-secret-jwt-token')
      expect(logged).not.toContain('super-secret-cookie')
      expect(logged).not.toContain('cron-secret-value')
      expect(logged).toContain('uat-test-agent')
      expect(logged).toContain('[REDACTED]')
    } finally {
      infoSpy.mockRestore()
      logSpy.mockRestore()
    }
  })
})
