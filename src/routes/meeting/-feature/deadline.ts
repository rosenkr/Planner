import { Temporal } from '@js-temporal/polyfill'
import { DAY, STEP, formatTime } from '../../availability/-editor/intervals.ts'

export const quarterHour = STEP * 60_000

export function firstMeetingInstant(date: string, minute: number, zone: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !zone || !Number.isInteger(minute) ||
    minute < 0 || minute >= DAY || minute % STEP !== 0) return
  try {
    const local = Temporal.PlainDateTime.from(date + 'T' + formatTime(minute))
    const zoned = local.toZonedDateTime(zone)
    // A skipped wall-clock time cannot be offered as a meeting start.
    if (zoned.toPlainDateTime().equals(local)) return zoned.epochMilliseconds
  } catch { return }
}

export function deadlineLimits(start: number, now: number) {
  const earliest = Math.ceil(now / quarterHour) * quarterHour + quarterHour
  const latest = start - quarterHour
  const midpoint = now + (start - now) / 2
  // At a half tick, choose the earlier deadline.
  const nearest = Math.ceil(midpoint / quarterHour - 0.5) * quarterHour
  const defaultValue = earliest <= latest ? Math.max(earliest, Math.min(latest, nearest)) : undefined
  return { earliest, latest, defaultValue }
}

export function formatDeadline(instant: number, zone: string) {
  const date = Temporal.Instant.fromEpochMilliseconds(instant).toZonedDateTimeISO(zone)
  return `${date.toPlainDate()} ${formatTime(date.hour * 60 + date.minute)} ${zone} (UTC${date.offset})`
}

export function responseWindow(milliseconds: number) {
  const minutes = Math.floor(milliseconds / 60_000)
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor(minutes / 60)
  const parts: string[] = []
  function add(amount: number, unit: string) {
    if (amount) parts.push(amount + ' ' + unit + (amount === 1 ? '' : 's'))
  }
  add(days, 'day')
  add(hours % 24, 'hour')
  add(minutes % 60, 'minute')
  return {
    color: hours >= 24 ? 'green' : hours >= 6 ? 'yellow' : 'orange',
    text: parts.join(' and ') || 'less than a minute',
  }
}
