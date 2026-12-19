import { toPercent, formatPercent, escapeCsvCell } from '../format'

describe('Eval percentage normalization (0-1 vs 0-100)', () => {
  it('converts 0..1 Prisma fractions to 0..100 percentages', () => {
    expect(toPercent(0.942)).toBeCloseTo(94.2, 2)
    expect(toPercent(1)).toBeCloseTo(100, 2)
    expect(toPercent(0)).toBe(0)
    expect(formatPercent(0.942)).toBe('94.2%')
  })

  it('preserves already-scaled 0..100 percentages', () => {
    expect(toPercent(94.5)).toBeCloseTo(94.5, 2)
    expect(formatPercent(94.5)).toBe('94.5%')
  })
})

describe('escapeCsvCell', () => {
  it('neutralizes spreadsheet formula prefixes (=, +, -, @)', () => {
    expect(escapeCsvCell('=CMD()')).toBe('"\'=CMD()"')
    expect(escapeCsvCell('+1+2')).toBe('"\'+1+2"')
    expect(escapeCsvCell('-2+3')).toBe('"\'-2+3"')
    expect(escapeCsvCell('@SUM(A1:A2)')).toBe('"\'@SUM(A1:A2)"')
  })

  it('quotes cells with commas, quotes, or newlines and leaves plain strings intact', () => {
    expect(escapeCsvCell('test-1')).toBe('test-1')
    expect(escapeCsvCell('a, "b"')).toBe('"a, ""b"""')
  })
})
