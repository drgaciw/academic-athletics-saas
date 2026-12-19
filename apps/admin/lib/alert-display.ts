export interface AlertSeverityStyle {
  container: string;
  badge: string;
}

export function getAlertSeverityStyle(severity: string): AlertSeverityStyle {
  const normalized = String(severity ?? '').toUpperCase();
  if (normalized === 'CRITICAL' || normalized === 'HIGH') {
    return {
      container: 'bg-red-50 border-red-200',
      badge: 'bg-red-100 text-red-800',
    };
  }
  if (normalized === 'MEDIUM') {
    return {
      container: 'bg-orange-50 border-orange-200',
      badge: 'bg-orange-100 text-orange-800',
    };
  }
  return {
    container: 'bg-blue-50 border-blue-200',
    badge: 'bg-blue-100 text-blue-800',
  };
}

export function isAlertUnresolved(alert: {
  status?: string | null;
  resolvedAt?: Date | string | null;
}): boolean {
  if (alert.resolvedAt) return false;
  const status = String(alert.status ?? '').toUpperCase();
  return status !== 'RESOLVED' && status !== 'DISMISSED';
}
