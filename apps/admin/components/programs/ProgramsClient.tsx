'use client'

import { useState, useTransition } from 'react'
import { Button } from '@aah/ui'
import { toast } from 'sonner'
import {
  cancelTutoringSession,
  createStudyHallSession,
  createTutoringSession,
} from '../../app/programs/actions'

interface OptionItem {
  id: string
  label: string
}

export function CancelSessionButton({ sessionId }: { sessionId: string }) {
  const [isPending, startTransition] = useTransition()

  const handleCancel = () => {
    startTransition(async () => {
      const result = await cancelTutoringSession(sessionId)
      if (result.success) {
        toast.success('Tutoring session cancelled')
      } else {
        toast.error(result.error ?? 'Failed to cancel session')
      }
    })
  }

  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={isPending}
      onClick={handleCancel}
    >
      {isPending ? 'Cancelling...' : 'Cancel'}
    </Button>
  )
}

export function TutoringSessionForm({
  students,
  tutors,
}: {
  students: OptionItem[]
  tutors: OptionItem[]
}) {
  const [open, setOpen] = useState(false)
  const [studentId, setStudentId] = useState(students[0]?.id ?? '')
  const [tutorId, setTutorId] = useState(tutors[0]?.id ?? '')
  const [subject, setSubject] = useState('')
  const [scheduledAt, setScheduledAt] = useState('')
  const [duration, setDuration] = useState('60')
  const [location, setLocation] = useState('')
  const [meetingType, setMeetingType] = useState<'IN_PERSON' | 'VIRTUAL'>('IN_PERSON')
  const [isPending, startTransition] = useTransition()

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    startTransition(async () => {
      const result = await createTutoringSession({
        studentId,
        tutorId,
        subject,
        scheduledAt,
        duration: Number(duration),
        location: location || undefined,
        meetingType,
      })
      if (result.success) {
        toast.success('Tutoring session scheduled')
        setSubject('')
        setScheduledAt('')
        setLocation('')
        setOpen(false)
      } else {
        toast.error(result.error ?? 'Failed to schedule session')
      }
    })
  }

  if (!open) {
    return (
      <Button type="button" onClick={() => setOpen(true)}>
        Schedule Tutoring Session
      </Button>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div>
        <label htmlFor="tutoring-student" className="block text-sm font-medium mb-1">
          Student
        </label>
        <select
          id="tutoring-student"
          className="w-full rounded-md border px-3 py-2 text-sm"
          value={studentId}
          onChange={(e) => setStudentId(e.target.value)}
          required
        >
          {students.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="tutoring-tutor" className="block text-sm font-medium mb-1">
          Tutor
        </label>
        <select
          id="tutoring-tutor"
          className="w-full rounded-md border px-3 py-2 text-sm"
          value={tutorId}
          onChange={(e) => setTutorId(e.target.value)}
          required
        >
          {tutors.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="tutoring-subject" className="block text-sm font-medium mb-1">
          Subject
        </label>
        <input
          id="tutoring-subject"
          type="text"
          className="w-full rounded-md border px-3 py-2 text-sm"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          required
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label htmlFor="tutoring-date" className="block text-sm font-medium mb-1">
            Date &amp; Time
          </label>
          <input
            id="tutoring-date"
            type="datetime-local"
            className="w-full rounded-md border px-3 py-2 text-sm"
            value={scheduledAt}
            onChange={(e) => setScheduledAt(e.target.value)}
            required
          />
        </div>
        <div>
          <label htmlFor="tutoring-duration" className="block text-sm font-medium mb-1">
            Duration (min)
          </label>
          <input
            id="tutoring-duration"
            type="number"
            min={15}
            max={240}
            step={15}
            className="w-full rounded-md border px-3 py-2 text-sm"
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
            required
          />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label htmlFor="tutoring-location" className="block text-sm font-medium mb-1">
            Location
          </label>
          <input
            id="tutoring-location"
            type="text"
            className="w-full rounded-md border px-3 py-2 text-sm"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="tutoring-type" className="block text-sm font-medium mb-1">
            Type
          </label>
          <select
            id="tutoring-type"
            className="w-full rounded-md border px-3 py-2 text-sm"
            value={meetingType}
            onChange={(e) => setMeetingType(e.target.value as 'IN_PERSON' | 'VIRTUAL')}
          >
            <option value="IN_PERSON">In Person</option>
            <option value="VIRTUAL">Virtual</option>
          </select>
        </div>
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={isPending}>
          {isPending ? 'Scheduling...' : 'Save Session'}
        </Button>
        <Button type="button" variant="outline" onClick={() => setOpen(false)}>
          Close
        </Button>
      </div>
    </form>
  )
}

export function StudyHallSessionForm({ students }: { students: OptionItem[] }) {
  const [open, setOpen] = useState(false)
  const [studentId, setStudentId] = useState(students[0]?.id ?? '')
  const [checkInTime, setCheckInTime] = useState('')
  const [duration, setDuration] = useState('60')
  const [location, setLocation] = useState('Athletic Study Center')
  const [activity, setActivity] = useState('STUDYING')
  const [isPending, startTransition] = useTransition()

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    startTransition(async () => {
      const result = await createStudyHallSession({
        studentId,
        checkInTime,
        duration: Number(duration),
        location,
        activity: activity || undefined,
      })
      if (result.success) {
        toast.success('Study hall session created')
        setCheckInTime('')
        setOpen(false)
      } else {
        toast.error(result.error ?? 'Failed to create study hall session')
      }
    })
  }

  if (!open) {
    return (
      <Button type="button" onClick={() => setOpen(true)}>
        Create Study Hall Session
      </Button>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div>
        <label htmlFor="sh-student" className="block text-sm font-medium mb-1">
          Student
        </label>
        <select
          id="sh-student"
          className="w-full rounded-md border px-3 py-2 text-sm"
          value={studentId}
          onChange={(e) => setStudentId(e.target.value)}
          required
        >
          {students.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label htmlFor="sh-checkin" className="block text-sm font-medium mb-1">
            Check-In Time
          </label>
          <input
            id="sh-checkin"
            type="datetime-local"
            className="w-full rounded-md border px-3 py-2 text-sm"
            value={checkInTime}
            onChange={(e) => setCheckInTime(e.target.value)}
            required
          />
        </div>
        <div>
          <label htmlFor="sh-duration" className="block text-sm font-medium mb-1">
            Duration (min)
          </label>
          <input
            id="sh-duration"
            type="number"
            min={15}
            max={480}
            className="w-full rounded-md border px-3 py-2 text-sm"
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
          />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label htmlFor="sh-location" className="block text-sm font-medium mb-1">
            Location
          </label>
          <input
            id="sh-location"
            type="text"
            className="w-full rounded-md border px-3 py-2 text-sm"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            required
          />
        </div>
        <div>
          <label htmlFor="sh-activity" className="block text-sm font-medium mb-1">
            Activity
          </label>
          <input
            id="sh-activity"
            type="text"
            className="w-full rounded-md border px-3 py-2 text-sm"
            value={activity}
            onChange={(e) => setActivity(e.target.value)}
          />
        </div>
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={isPending}>
          {isPending ? 'Saving...' : 'Save Study Hall'}
        </Button>
        <Button type="button" variant="outline" onClick={() => setOpen(false)}>
          Close
        </Button>
      </div>
    </form>
  )
}
