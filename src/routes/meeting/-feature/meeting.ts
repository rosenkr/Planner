import { firstMeetingInstant, deadlineLimits, formatDeadline, quarterHour } from './deadline.ts'
import type { Schedule, MeetingResult } from './recommendations.ts'

export type MeetingInput = {
  name: string
  firstDate: string
  lastDate: string
  minMinutes: number
  maxMinutes: number
  capacity: number
  creatorParticipantName?: string
  timeZone: string
  firstStartMinute: number
  responseDeadline: number
}

export type MeetingInfo = Omit<MeetingInput, 'creatorParticipantName' | 'responseDeadline'> & { code: string; deadline: number; expires: number }
export type Entry =
  | { state: 'missing' | 'expired' }
  | { state: 'join' | 'full'; meeting: MeetingInfo }
  | { state: 'member'; meeting: MeetingInfo; draft: Schedule; submitted: boolean; revision: number; recoveryCode?: string }
  | { state: 'closed'; meeting: MeetingInfo; result: MeetingResult }

export function latestInviteEntry(current: Entry, incoming: Entry): Entry {
  // A delayed response must never restore an editor or results after access ends.
  if (current.state === 'expired' || (current.state === 'missing' && incoming.state !== 'expired')) return current
  if (current.state === 'closed' && 'meeting' in incoming) return current
  if (current.state === 'full' && incoming.state === 'join') return current
  return incoming
}

export const invitePattern = /^[A-Za-z0-9_-]{8}$/

export function formatInviteUrl(code: string, origin: string) {
  return new URL('/invite/' + code, origin).href
}

export const incompleteDateError = 'Enter all eight digits in yyyy-mm-dd order.'

export function meetingDateError(value: string, currentYear: number): string | undefined {
  if (typeof value !== 'string' || !/^\d{4}/.test(value)) return incompleteDateError
  const year = Number(value.slice(0, 4))
  if (year < currentYear) return `Enter ${currentYear} or a later year.`

  if (!/^\d{4}-\d{2}/.test(value)) return incompleteDateError
  const month = Number(value.slice(5, 7))
  if (month < 1 || month > 12) return 'Enter a month from 01 to 12.'

  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return incompleteDateError
  const day = Number(value.slice(8))
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  if (day < 1 || day > lastDay) return `Enter a day from 01 to ${lastDay} for this month.`
}

export type MeetingFieldErrors = Partial<Record<keyof MeetingInput, string>>

export function meetingFieldErrors(input: MeetingInput, now = Date.now()): MeetingFieldErrors {
  const errors: MeetingFieldErrors = {}
  if (!input) return { name: 'Enter a meeting name.' }
  if (typeof input.name !== 'string' || !input.name.trim()) errors.name = 'Enter a meeting name.'
  if (input.creatorParticipantName !== undefined && (typeof input.creatorParticipantName !== 'string' || !input.creatorParticipantName.trim()))
    errors.creatorParticipantName = 'Enter your name.'
  for (const field of ['minMinutes', 'maxMinutes'] as const) {
    const minutes = input[field]
    if (!Number.isInteger(minutes) || minutes < 15 || minutes > 1440 || minutes % 15 !== 0)
      errors[field] = 'Choose a duration from 15 to 1440 minutes in 15-minute steps.'
  }
  if (!errors.minMinutes && !errors.maxMinutes && input.minMinutes > input.maxMinutes)
    errors.minMinutes = 'Minimum meeting duration must be no greater than the preferred meeting duration.'
  if (!Number.isSafeInteger(input.capacity) || input.capacity < 2) errors.capacity = 'Choose at least two participants.'
  else if (input.capacity > 2_147_483_647) errors.capacity = 'Choose at most 2,147,483,647 participants.'

  let currentYear = new Date(now).getFullYear()
  if (typeof input.timeZone !== 'string' || !input.timeZone || /^[+-]/.test(input.timeZone)) {
    errors.timeZone = 'A device time zone is required.'
  } else {
    try { currentYear = Number(new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: input.timeZone }).format(now)) }
    catch { errors.timeZone = 'The device time zone is unrecognized.' }
  }
  for (const field of ['firstDate', 'lastDate'] as const) {
    const message = meetingDateError(input[field], currentYear)
    if (message) errors[field] = message
  }
  if (!errors.firstDate && !errors.lastDate && input.lastDate < input.firstDate)
    errors.lastDate = 'Choose an end date on or after the start date.'
  if (!errors.firstDate && !errors.timeZone) {
    const start = firstMeetingInstant(input.firstDate, input.firstStartMinute, input.timeZone)
    if (start === undefined) {
      errors.firstStartMinute = 'Choose a valid quarter-hour start time in the meeting time zone.'
    } else {
      const { earliest, latest } = deadlineLimits(start, now)
      if (latest < earliest)
        errors.firstStartMinute = 'The earliest possible meeting start is ' + formatDeadline(earliest + quarterHour, input.timeZone) + '.'
      else if (!Number.isSafeInteger(input.responseDeadline) || input.responseDeadline % quarterHour !== 0 ||
        input.responseDeadline < earliest || input.responseDeadline > latest)
        errors.responseDeadline = 'Choose a voting deadline between ' + formatDeadline(earliest, input.timeZone) +
          ' and ' + formatDeadline(latest, input.timeZone) + '.'
    }
  }
  return errors
}
