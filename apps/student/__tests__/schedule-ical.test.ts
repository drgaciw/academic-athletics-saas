import { detectScheduleConflicts, generateICalContent } from '../lib/schedule-export'

describe('Student schedule conflict detection & RFC 5545 iCal export', () => {
  it('flags overlapping calendar events as conflicts and leaves non-overlapping ones clean', () => {
    const events = [
      {
        id: '1',
        title: 'MATH 101',
        type: 'class' as const,
        start: new Date('2026-12-21T09:00:00Z'),
        end: new Date('2026-12-21T10:30:00Z'),
      },
      {
        id: '2',
        title: 'Soccer Practice',
        type: 'practice' as const,
        start: new Date('2026-12-21T10:00:00Z'),
        end: new Date('2026-12-21T11:30:00Z'),
      },
      {
        id: '3',
        title: 'Study Hall',
        type: 'study-hall' as const,
        start: new Date('2026-12-21T13:00:00Z'),
        end: new Date('2026-12-21T14:00:00Z'),
      },
    ]

    const annotated = detectScheduleConflicts(events)
    expect(annotated[0].conflict).toBe(true)
    expect(annotated[1].conflict).toBe(true)
    expect(annotated[2].conflict).toBe(false)
  })

  it('escapes commas, semicolons, backslashes, and newlines per RFC 5545', () => {
    const ics = generateICalContent([
      {
        id: 'ev-1',
        title: 'Calculus, Part 1; Honors',
        type: 'class',
        start: new Date('2026-12-21T09:00:00Z'),
        end: new Date('2026-12-21T10:00:00Z'),
        location: 'Hall A\\Room 2, Floor 3',
        description: 'Bring notes;\nQuiz on Ch. 4',
      },
    ])

    expect(ics).toContain('SUMMARY:Calculus\\, Part 1\\; Honors')
    expect(ics).toContain('LOCATION:Hall A\\\\Room 2\\, Floor 3')
    expect(ics).toContain('DESCRIPTION:Bring notes\\;\\nQuiz on Ch. 4')
  })
})
