import { format, parseISO } from 'date-fns'

export function formatHours(hours: number): string {
  if (hours === 0) return '0h'
  const h = Math.floor(hours)
  const m = Math.round((hours - h) * 60)
  if (m === 0) return `${h}h`
  if (h === 0) return `${m}m`
  return `${h}h ${m}m`
}

export function formatHoursDecimal(hours: number): string {
  return `${Math.round(hours * 10) / 10}h`
}

export function formatDate(dateStr: string): string {
  try {
    return format(parseISO(dateStr), 'MMM d, yyyy')
  } catch {
    return dateStr
  }
}

export function formatDateShort(dateStr: string): string {
  try {
    return format(parseISO(dateStr), 'MMM d')
  } catch {
    return dateStr
  }
}

export function formatPercent(value: number): string {
  return `${Math.round(value)}%`
}

export function formatNumber(value: number): string {
  return value.toLocaleString('en-US')
}

const HOURLY_RATE = 24

export function formatCost(hours: number): string {
  const cost = Math.round(hours * HOURLY_RATE)
  return `$${cost.toLocaleString('en-US')}`
}
