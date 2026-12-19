import type { CalendarEvent } from '@aah/ui'

/**
 * Flags overlapping calendar events so conflict banners and UI styling work accurately.
 */
export function detectScheduleConflicts(events: CalendarEvent[]): CalendarEvent[] {
  return events.map((event, idx) => {
    const startMs = event.start.getTime()
    const endMs = event.end.getTime()
    const hasOverlap = events.some((other, otherIdx) => {
      if (idx === otherIdx) return false
      return startMs < other.end.getTime() && endMs > other.start.getTime()
    })
    return { ...event, conflict: hasOverlap }
  })
}

function escapeICalText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
}

function formatICalDate(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '')
}

export function generateICalContent(events: CalendarEvent[]): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Athletic Academics Hub//Schedule//EN',
    'CALSCALE:GREGORIAN',
  ]

  events.forEach((event) => {
    lines.push('BEGIN:VEVENT')
    lines.push(`UID:${event.id}@athleticacademics.com`)
    lines.push(`DTSTAMP:${formatICalDate(new Date())}`)
    lines.push(`DTSTART:${formatICalDate(event.start)}`)
    lines.push(`DTEND:${formatICalDate(event.end)}`)
    lines.push(`SUMMARY:${escapeICalText(event.title)}`)
    if (event.location) {
      lines.push(`LOCATION:${escapeICalText(event.location)}`)
    }
    if (event.description) {
      lines.push(`DESCRIPTION:${escapeICalText(event.description)}`)
    }
    lines.push('END:VEVENT')
  })

  lines.push('END:VCALENDAR')
  return lines.join('\r\n')
}
