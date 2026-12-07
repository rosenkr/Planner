import assert from 'node:assert/strict'
import test, { before, after } from 'node:test'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { database } from '../../../db/client.server.ts'
import { deleteExpiredMeetings } from '../../../db/expiration.server.ts'
import { toPublicEntry } from './entry.server.ts'
import { incompleteDateError, latestInviteEntry, meetingDateError, meetingFieldErrors, type Entry, type MeetingInput } from './meeting.ts'
import { createMeeting, createMeetingRegistration, getEntry, joinMeeting, recoverParticipant, replaceRecoveryCode, MeetingValidationError, writeSchedule } from './store.server.ts'
import { deadlineLimits, firstMeetingInstant, responseWindow } from './deadline.ts'
import { recommend } from './recommendations.ts'

if (!process.env.DATABASE_URL && existsSync('.env')) process.loadEnvFile('.env')
const testUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL
const dbTest = testUrl ? test : test.skip
const testMeetingName = 'Planner test ' + randomUUID()
const originalUrl = process.env.DATABASE_URL
const schema = 'planner_test_' + randomUUID().replaceAll('-', '')

before(async () => {
  if (!testUrl) return
  // Exercise the same unscoped cleanup as the scheduler in an isolated schema.
  const url = new URL(testUrl)
  url.searchParams.set('search_path', schema)
  process.env.DATABASE_URL = url.href
  const sql = database()
  await sql`CREATE SCHEMA ${sql(schema)}`
  for (const migration of [
    '../../../db/migrations/V1__initial_schema.sql',
    '../../../recovery/V2__participant_recovery.sql',
    '../../../db/migrations/V3__meeting_expiration.sql',
    '../../../db/migrations/V4__first_possible_meeting_time.sql',
  ]) await sql.file(fileURLToPath(new URL(migration, import.meta.url)))
})

after(async () => {
  if (!testUrl) return
  const sql = database()
  try {
    await sql`DROP SCHEMA IF EXISTS ${sql(schema)} CASCADE`
  } finally {
    await sql.end()
    if (originalUrl) process.env.DATABASE_URL = originalUrl
    else delete process.env.DATABASE_URL
  }
})

const input: MeetingInput = {
  name: testMeetingName, firstDate: '2026-03-29', lastDate: '2026-03-29',
  firstStartMinute: 0, responseDeadline: Date.parse('2026-03-28T17:00Z'),
  timeZone: 'Europe/Stockholm', minMinutes: 15, maxMinutes: 60, capacity: 2,
}
const now = Date.parse('2026-03-01T12:00Z')

test('late invite responses cannot restore registration, editing or expired results', () => {
  const meeting = { ...input, code: 'TestLink', deadline: now, expires: now + 86400000 }
  const join: Entry = { state: 'join', meeting }
  const full: Entry = { state: 'full', meeting }
  const member: Entry = { state: 'member', meeting, draft: {}, submitted: false, revision: 0 }
  const closed: Entry = { state: 'closed', meeting, result: { responses: 0, main: null, alternatives: [] } }
  const expired: Entry = { state: 'expired' }
  assert.equal(latestInviteEntry(full, join), full)
  assert.equal(latestInviteEntry(full, member), member)
  assert.equal(latestInviteEntry(closed, member), closed)
  assert.equal(latestInviteEntry(member, closed), closed)
  assert.equal(latestInviteEntry(expired, closed), expired)
})

dbTest('deadline and inclusive expiry use local midnight on both sides of a daylight-saving change', async () => {
  const code = await createMeeting(input, 'creator', now)
  const entry = await getEntry(code, 'creator', now)
  assert.equal(entry.state, 'join')
  if (!('meeting' in entry)) assert.fail('Expected meeting details')
  const deadline = Date.parse('2026-03-28T17:00Z')
  const expires = Date.parse('2026-03-29T22:00Z')
  assert.equal(entry.meeting.deadline, deadline)
  assert.equal(entry.meeting.expires, expires)
  await assert.rejects(() => createMeeting(input, 'creator', deadline), error =>
    error instanceof MeetingValidationError && !!error.fields.responseDeadline)
  assert.equal((await joinMeeting(code, 'visitor', 'B', deadline)).state, 'closed')
  assert.equal((await getEntry(code, 'creator', expires)).state, 'expired')
})

dbTest('creating a link leaves all spots available to invitees by default', async () => {
  const code = await createMeeting(input, 'creator', now)
  assert.equal((await getEntry(code, 'creator', now)).state, 'join')
  assert.equal((await joinMeeting(code, 'guest1', 'Alex', now)).state, 'member')
  assert.equal((await joinMeeting(code, 'guest2', 'Sam', now)).state, 'member')
  assert.equal((await getEntry(code, 'creator', now)).state, 'full')
})

dbTest('a creator who opts in takes one spot and can revisit as a member', async () => {
  const code = await createMeeting({ ...input, creatorParticipantName: 'Alex' }, 'creator', now)
  assert.match(code, /^[A-Za-z0-9_-]{8}$/)
  assert.equal((await getEntry(code, 'creator', now)).state, 'member')
  assert.equal((await joinMeeting(code, 'creator', 'Alex', now)).state, 'member')
  assert.equal((await getEntry(code, 'guest', now)).state, 'join')
  assert.equal((await joinMeeting(code, 'guest', 'Alex', now)).state, 'member')
  assert.equal((await joinMeeting(code, 'guest', 'Alex', now)).state, 'member')
  assert.equal((await joinMeeting(code, 'stranger', 'Alex', now)).state, 'full')
  assert.equal((await getEntry(code, 'creator', now)).state, 'member')
  assert.equal((await getEntry(code, undefined, now)).state, 'full')
})

dbTest('two concurrent registrations cannot claim the same last spot', async () => {
  const code = await createMeeting({ ...input, creatorParticipantName: 'Alex' }, 'owner', now)
  const entries = await Promise.all(['one', 'two'].map(token => joinMeeting(code, token, token, now)))
  assert.deepEqual(entries.map(entry => entry.state).sort(), ['full', 'member'])
})

test('assigns validation errors to the fields that need correcting', () => {
  for (const [field, invalid] of [
    ['firstDate', { firstDate: '2026-02-30' }], ['lastDate', { lastDate: '2026-03-28' }],
    ['minMinutes', { minMinutes: 0 }], ['maxMinutes', { maxMinutes: 50 }], ['minMinutes', { minMinutes: 90 }],
    ['capacity', { capacity: 1 }], ['capacity', { capacity: 2.5 }], ['name', { name: ' ' }],
    ['creatorParticipantName', { creatorParticipantName: ' ' }], ['timeZone', { timeZone: 'Made/Up' }],
    ['timeZone', { timeZone: '+02:00' }],
  ] as const) {
    assert.deepEqual(Object.keys(meetingFieldErrors({ ...input, ...invalid }, now)), [field])
  }
})

test('date feedback identifies the first invalid year, month or day during entry', () => {
  assert.equal(meetingDateError('202', 2026), incompleteDateError)
  assert.match(meetingDateError('2025-', 2026)!, /2026 or a later year/)
  assert.equal(meetingDateError('2026-0', 2026), incompleteDateError)
  for (const month of ['00', '13', '99']) {
    assert.match(meetingDateError(`2026-${month}-`, 2026)!, /month from 01 to 12/)
  }
  for (const [year, month, days] of [
    [2026, 1, 31], [2026, 2, 28], [2026, 4, 30], [2026, 12, 31],
    [2028, 2, 29], [2100, 2, 28], [2400, 2, 29],
  ]) {
    const prefix = `${year}-${String(month).padStart(2, '0')}-`
    assert.equal(meetingDateError(prefix + days, 2026), undefined)
    for (const day of ['00', String(days + 1)]) {
      assert.match(meetingDateError(prefix + day, 2026)!, new RegExp(`day from 01 to ${days}`))
    }
  }
})

dbTest('creation validates both date fields against the year in the meeting time zone', async () => {
  const newYearInStockholm = Date.parse('2025-12-31T23:30Z')
  for (const field of ['firstDate', 'lastDate']) {
    await assert.rejects(() => createMeeting({ ...input, [field]: '2025-12-31' }, 'creator', newYearInStockholm), /2026 or a later year/)
    await assert.rejects(() => createMeeting({ ...input, [field]: '2100-02-29' }, 'creator', now), /day from 01 to 28/)
  }
})

test('deadline bounds round up before adding 15 minutes, including across midnight', () => {
  const start = Date.parse('2026-12-03T08:00Z')
  for (const [time, earliest] of [['23:40', '00:00'], ['23:45', '00:00'], ['23:46', '00:15']]) {
    const limits = deadlineLimits(start, Date.parse('2026-12-02T' + time + 'Z'))
    assert.equal(limits.earliest, Date.parse('2026-12-03T' + earliest + 'Z'))
    assert.equal(limits.latest, Date.parse('2026-12-03T07:45Z'))
  }
  const three = Date.parse('2026-12-03T03:00Z')
  assert.equal(deadlineLimits(three, three - 45 * 60_000).defaultValue, three - 30 * 60_000)
  assert.equal(deadlineLimits(three, three - 30 * 60_000).defaultValue, three - 15 * 60_000)
  assert.equal(deadlineLimits(three, three - 29 * 60_000).defaultValue, undefined)
  assert.equal(firstMeetingInstant('2026-03-29', 150, input.timeZone), undefined)
  assert.equal(responseWindow(86400000).color, 'green')
  assert.equal(responseWindow(86400000 - 1).color, 'yellow')
  assert.equal(responseWindow(21600000).color, 'yellow')
  assert.equal(responseWindow(21600000 - 1).color, 'orange')
})

dbTest('same-day deadline is checked at creation and first start survives a round trip', async () => {
  const options = { ...input, firstDate: '2026-12-03', lastDate: '2026-12-03', timeZone: 'UTC',
    firstStartMinute: 180, responseDeadline: Date.parse('2026-12-03T02:45Z') }
  const createAt = Date.parse('2026-12-03T02:30Z')
  const code = await createMeeting(options, 'owner', createAt)
  const entry = await getEntry(code, undefined, createAt)
  assert.ok(entry.state === 'join')
  assert.equal(entry.meeting.firstStartMinute, 180)
  assert.equal(entry.meeting.deadline, options.responseDeadline)
  await assert.rejects(createMeeting(options, 'owner', createAt + 1), /03:15/)
  await assert.rejects(createMeeting({ ...options, firstStartMinute: 195 }, 'owner', createAt + 1), /03:00/)
  for (const deadline of [options.responseDeadline + 1, options.responseDeadline + 900_000]) {
    await assert.rejects(createMeeting({ ...options, responseDeadline: deadline }, 'owner', createAt), /voting deadline/)
  }
})

const windows = { '2026-03-29': [{ start: 540, end: 600 }] }
const later = { '2026-03-29': [{ start: 900, end: 960 }] }

dbTest('drafts resume privately and only explicit submissions can close the meeting early', async () => {
  const code = await createMeeting(input, 'owner', now)
  assert.equal((await writeSchedule(code, 'stranger', windows, 0, true, now)).state, 'join')
  for (const token of ['one', 'two']) await joinMeeting(code, token, token, now)
  await writeSchedule(code, 'one', windows, 0, false, now)
  const member = await getEntry(code, 'one', now)
  assert.ok(member.state === 'member' && !member.submitted)
  assert.deepEqual(member.draft, windows)
  await assert.rejects(() => writeSchedule(code, 'one', later, 0, true, now), /another session/)
  await assert.rejects(() => writeSchedule(code, 'one', { '2026-03-30': [] }, 1, true, now), /dates/)
  await assert.rejects(() => writeSchedule(code, 'one', { '2026-03-29': [{ start: 1, end: 5 }] }, 1, true, now), /15-minute/)
  await writeSchedule(code, 'one', later, 1, true, now)
  await writeSchedule(code, 'one', windows, 2, true, now)
  await writeSchedule(code, 'one', later, 3, false, now)
  const final = toPublicEntry(await writeSchedule(code, 'two', windows, 0, true, now))
  assert.ok(final.state === 'closed')
  assert.deepEqual(Object.keys(final).sort(), ['meeting', 'result', 'state'])
  assert.equal(final.result.responses, 2)
  assert.deepEqual(final.result.main, { day: '2026-03-29', start: 540, end: 600, attendance: 2 })
  assert.deepEqual(toPublicEntry(await getEntry(code, undefined, now)), final)
  assert.deepEqual(toPublicEntry(await joinMeeting(code, 'visitor', 'Visitor', now)), final)
  assert.deepEqual(toPublicEntry(await writeSchedule(code, 'one', {}, 4, true, now)), final)
})

dbTest('deadline freezes just the submitted answers and counts explicitly empty submissions', async () => {
  for (const responses of [0, 1, 2, 3]) {
    const code = await createMeeting({ ...input, capacity: 4 }, 'creator', now)
    for (let i = 0; i < 4; i++) {
      await joinMeeting(code, String(i), 'Guest', now)
      await writeSchedule(code, String(i), i === 2 ? {} : windows, 0, i < responses, now)
    }
    const final = toPublicEntry(await getEntry(code, undefined, Date.parse('2026-03-28T17:00Z')))
    assert.ok(final.state === 'closed')
    assert.equal(final.result.responses, responses)
    assert.equal(final.result.main?.attendance ?? 0, responses >= 2 ? 2 : 0)
  }
})

test('ranking prefers earlier maximum-duration ties and distinct shorter slots that improve attendance', () => {
  const short = { '2026-03-29': [{ start: 555, end: 585 }] }
  const combined = { '2026-03-29': [...windows['2026-03-29'], ...later['2026-03-29']] }
  const result = recommend([combined, combined, short], input)
  assert.equal(result.main?.start, 540)
  assert.deepEqual(result.alternatives, [{ day: '2026-03-29', start: 555, end: 585, attendance: 3 }])
  const onlyShort = recommend([short, short], input)
  assert.equal(onlyShort.main, null)
  assert.equal(onlyShort.alternatives.length, 1)
  assert.deepEqual(recommend([windows, later], input), { responses: 2, main: null, alternatives: [] })
})

test('equal minimum and preferred durations allow only exact-length recommendations', () => {
  const exact = { ...input, minMinutes: 120, maxMinutes: 120 }
  const available = { [input.firstDate]: [{ start: 540, end: 660 }] }
  assert.deepEqual(meetingFieldErrors(exact, now), {})
  assert.deepEqual(recommend([available, available, windows], exact), {
    responses: 3, main: { day: input.firstDate, start: 540, end: 660, attendance: 2 }, alternatives: [],
  })
})

test('main and shorter recommendations respect the first start only on the first day', () => {
  const day = input.firstDate
  const next = '2026-03-30'
  const schedule = { [day]: [{ start: 0, end: 555 }], [next]: [{ start: 0, end: 60 }] }
  const extra = { [day]: [{ start: 0, end: 525 }] }
  const result = recommend([schedule, schedule, extra], { ...input, firstStartMinute: 510 })
  assert.deepEqual(result.main, { day: next, start: 0, end: 60, attendance: 2 })
  assert.deepEqual(result.alternatives, [{ day, start: 510, end: 525, attendance: 3 }])
  assert.equal(recommend([schedule, schedule], { ...input, firstStartMinute: 495 }).main?.start, 495)
})

dbTest('recovery attaches a second device to the same participant, including at capacity', async () => {
  const { code, recoveryCode } = await createMeetingRegistration({ ...input, creatorParticipantName: 'Alex' }, 'owner', now)
  assert.ok(recoveryCode)
  const guest = await joinMeeting(code, 'guest', 'Alex', now)
  assert.ok(guest.state === 'member' && guest.recoveryCode)
  await writeSchedule(code, 'guest', windows, 0, true, now)

  const other = await createMeeting(input, 'creator', now)
  const rejected = await recoverParticipant(other, 'visitor', guest.recoveryCode, now)
  assert.ok(rejected.error)
  assert.equal(rejected.entry.state, 'join')
  assert.equal((await getEntry(other, 'visitor', now)).state, 'join')

  const recovered = await recoverParticipant(code, 'phone', guest.recoveryCode.toUpperCase(), now)
  assert.equal(recovered.error, undefined)
  const original = await getEntry(code, 'guest', now)
  assert.ok(original.state === 'member' && original.submitted)
  assert.equal(original.recoveryCode, undefined)
  assert.deepEqual(recovered.entry, original)
  assert.deepEqual(await getEntry(code, 'phone', now), original)
  await writeSchedule(code, 'phone', later, 1, false, now)
  const changed = await getEntry(code, 'guest', now)
  assert.ok(changed.state === 'member')
  assert.deepEqual(changed.draft, later)
  assert.equal((await getEntry(code, 'stranger', now)).state, 'full')
  assert.equal(await replaceRecoveryCode(code, 'stranger', now), undefined)

  // Existing sessions, including registrations predating this migration, can issue a fresh code.
  const fresh = await replaceRecoveryCode(code, 'owner', now)
  assert.ok(fresh)
  assert.ok((await recoverParticipant(code, 'third', recoveryCode, now)).error)
  assert.equal((await recoverParticipant(code, 'third', fresh, now)).entry.state, 'member')
  assert.equal((await getEntry(code, 'owner', now)).state, 'member')
})

dbTest('recovery throttling survives new browser tokens and expires after ten minutes', async () => {
  const { code, recoveryCode } = await createMeetingRegistration({ ...input, creatorParticipantName: 'A' }, 'owner', now)
  assert.ok(recoveryCode)
  await Promise.all(Array.from({ length: 30 }, (_, i) => recoverParticipant(code, String(i), '', now)))
  const limited = await recoverParticipant(code, 'fresh', recoveryCode, now)
  assert.match(limited.error ?? '', /Too many/)
  assert.equal(limited.entry.state, 'join')
  assert.equal((await getEntry(code, 'owner', now)).state, 'member')
  assert.equal((await recoverParticipant(code, 'fresh', recoveryCode, now + 600_000)).entry.state, 'member')
})

dbTest('expired invites deny every operation before and after unattended cleanup', async () => {
  const past = { ...input, firstDate: '2000-03-26', lastDate: '2000-03-26', responseDeadline: Date.parse('2000-03-25T17:00Z'), creatorParticipantName: 'Alex' }
  const createdAt = Date.parse('2000-03-01T12:00Z')
  const { code, recoveryCode } = await createMeetingRegistration(past, 'owner', createdAt)
  assert.ok(recoveryCode)
  await writeSchedule(code, 'owner', { [past.firstDate]: [{ start: 540, end: 600 }] }, 0, true, createdAt)
  await recoverParticipant(code, 'visitor', 'invalid', createdAt)
  const sql = database()
  const [ids] = await sql`SELECT m.id, p.id AS member FROM meetings m
    JOIN participants p ON p.meeting_id = m.id WHERE invite_code = ${code}`
  const expires = Date.parse('2000-03-26T22:00Z')
  const closed = toPublicEntry(await getEntry(code, undefined, expires - 1))
  assert.ok(closed.state === 'closed' && closed.result.responses === 1)
  assert.deepEqual(toPublicEntry(await joinMeeting(code, 'visitor', 'Visitor', expires - 1)), closed)
  assert.deepEqual(toPublicEntry(await writeSchedule(code, 'owner', {}, 1, true, expires - 1)), closed)

  async function assertExpired() {
    assert.deepEqual(await getEntry(code, 'owner', expires), { state: 'expired' })
    assert.deepEqual(await joinMeeting(code, 'visitor', 'Visitor', expires), { state: 'expired' })
    assert.deepEqual(await writeSchedule(code, 'owner', {}, 1, true, expires), { state: 'expired' })
    assert.deepEqual((await recoverParticipant(code, 'visitor', recoveryCode!, expires)).entry, { state: 'expired' })
    assert.equal(await replaceRecoveryCode(code, 'owner', expires), undefined)
  }
  await assertExpired()
  const future = await createMeeting({ ...input, firstDate: '2099-03-29', lastDate: '2099-03-29' }, 'owner', now)
  assert.ok(await deleteExpiredMeetings() >= 1)
  await assertExpired()
  assert.equal((await getEntry(future, undefined, now)).state, 'join')
  assert.equal(await deleteExpiredMeetings(), 0)
  assert.deepEqual(await getEntry(code + 'x', undefined), { state: 'missing' })
  assert.equal((await sql`SELECT FROM meetings WHERE id = ${ids.id}`).length, 0)
  assert.equal((await sql`SELECT FROM participants WHERE meeting_id = ${ids.id}`).length, 0)
  assert.equal((await sql`SELECT FROM participant_sessions WHERE meeting_id = ${ids.id}`).length, 0)
  assert.equal((await sql`SELECT FROM recovery_attempts WHERE meeting_id = ${ids.id}`).length, 0)
  assert.equal((await sql`SELECT FROM availability_intervals WHERE participant_id = ${ids.member}`).length, 0)
  const reused = await sql`INSERT INTO meetings
    (invite_code, name, first_date, last_date, time_zone, min_minutes, max_minutes, capacity, response_deadline, expires_at)
    SELECT ${code}, name, first_date, last_date, time_zone, min_minutes, max_minutes, capacity, response_deadline, expires_at
    FROM meetings WHERE invite_code = ${future} RETURNING id`
  assert.equal(reused.length, 0)
})
