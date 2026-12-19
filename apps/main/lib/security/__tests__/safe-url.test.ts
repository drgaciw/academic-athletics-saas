import { safeExternalUrl } from '../safe-url'

describe('safeExternalUrl', () => {
  it('allows http and https URLs', () => {
    expect(safeExternalUrl('https://www.ncaa.org/news')).toBe('https://www.ncaa.org/news')
    expect(safeExternalUrl('http://example.com/feed')).toBe('http://example.com/feed')
  })

  it('rejects javascript:, data:, vbscript:, and malformed URLs', () => {
    expect(safeExternalUrl('javascript:alert(1)')).toBeNull()
    expect(safeExternalUrl('JAVASCRIPT:alert(1)')).toBeNull()
    expect(safeExternalUrl('data:text/html,<script>alert(1)</script>')).toBeNull()
    expect(safeExternalUrl('vbscript:msgbox(1)')).toBeNull()
    expect(safeExternalUrl('not-a-url')).toBeNull()
    expect(safeExternalUrl('')).toBeNull()
    expect(safeExternalUrl(null)).toBeNull()
  })
})
