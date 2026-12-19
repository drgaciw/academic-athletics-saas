// Pusher real-time WebSocket integration (FERPA private channels)
import Pusher from 'pusher'

let pusherInstance: Pusher | null = null

export function isPusherConfigured(): boolean {
  return Boolean(
    process.env.PUSHER_APP_ID?.trim() &&
      process.env.PUSHER_KEY?.trim() &&
      process.env.PUSHER_SECRET?.trim()
  )
}

export function getPusherInstance(): Pusher | null {
  if (!isPusherConfigured()) return null
  if (!pusherInstance) {
    pusherInstance = new Pusher({
      appId: process.env.PUSHER_APP_ID!.trim(),
      key: process.env.PUSHER_KEY!.trim(),
      secret: process.env.PUSHER_SECRET!.trim(),
      cluster: process.env.PUSHER_CLUSTER?.trim() || 'us2',
      useTLS: true,
    })
  }
  return pusherInstance
}

export function resetPusherInstance(): void {
  pusherInstance = null
}

export async function sendAlertNotification(
  studentId: string,
  alert: {
    id: string
    type: string
    severity: string
    title: string
    message: string
    metadata?: unknown
  }
) {
  const pusher = getPusherInstance()
  if (!pusher) {
    return { success: false, skipped: true }
  }

  try {
    await pusher.trigger(`private-student-${studentId}`, 'alert', {
      alertId: alert.id,
      type: alert.type,
      severity: alert.severity,
      title: alert.title,
      message: alert.message,
      metadata: alert.metadata,
      timestamp: new Date().toISOString(),
    })

    if (alert.severity === 'CRITICAL' || alert.severity === 'HIGH') {
      await pusher.trigger('private-alerts-priority', 'new-alert', {
        studentId,
        alertId: alert.id,
        severity: alert.severity,
        title: alert.title,
        timestamp: new Date().toISOString(),
      })
    }

    return { success: true }
  } catch (error) {
    console.error('Failed to send Pusher notification:', error)
    return { success: false, error }
  }
}

export async function sendInterventionUpdate(
  studentId: string,
  intervention: {
    id: string
    planType: string
    status: string
    title: string
  }
) {
  const pusher = getPusherInstance()
  if (!pusher) {
    return { success: false, skipped: true }
  }

  try {
    await pusher.trigger(`private-student-${studentId}`, 'intervention-update', {
      interventionId: intervention.id,
      planType: intervention.planType,
      status: intervention.status,
      title: intervention.title,
      timestamp: new Date().toISOString(),
    })

    return { success: true }
  } catch (error) {
    console.error('Failed to send intervention update:', error)
    return { success: false, error }
  }
}

export async function sendProgressReportNotification(
  studentId: string,
  report: {
    id: string
    courseName: string
    currentGrade?: string
    concerns: string[]
  }
) {
  const pusher = getPusherInstance()
  if (!pusher) {
    return { success: false, skipped: true }
  }

  try {
    await pusher.trigger(`private-student-${studentId}`, 'progress-report', {
      reportId: report.id,
      courseName: report.courseName,
      currentGrade: report.currentGrade,
      hasConcerns: report.concerns.length > 0,
      timestamp: new Date().toISOString(),
    })

    return { success: true }
  } catch (error) {
    console.error('Failed to send progress report notification:', error)
    return { success: false, error }
  }
}
