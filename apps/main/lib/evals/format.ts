/**
 * Normalizes evaluation metrics stored either as 0..1 fractions (Prisma EvalMetrics)
 * or 0..100 percentages (mock/trend datasets) into a consistent 0..100 percentage scale.
 */
export function toPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return value > 0 && value <= 1 ? value * 100 : value;
}

export function formatPercent(value: number, decimals = 1): string {
  return `${toPercent(value).toFixed(decimals)}%`;
}

/**
 * RFC 4180 CSV cell escaping with spreadsheet formula-injection neutralization
 * (prefixes cells starting with =, +, -, @ with a single quote).
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (neutralized !== raw || /[",\r\n]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}
