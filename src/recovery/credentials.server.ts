import { createHash, randomInt, scrypt } from 'node:crypto'
import type { TransactionSql } from 'postgres'
import { words } from './words.ts'

export function sessionKey(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

function verifier(meetingId: string, code: string): Promise<string> {
  // The random meeting UUID salts the indexed lookup. No participant name is needed.
  return new Promise((resolve, reject) => {
    scrypt(code, meetingId, 32, { N: 32768, maxmem: 64 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error)
      else resolve(key.toString('hex'))
    })
  })
}

export async function issueRecoveryCode(sql: TransactionSql, meetingId: string, participantId: string) {
  // All callers hold the meeting write lock (or have just created this meeting).
  for (;;) {
    const code = Array.from({ length: 4 }, () => words[randomInt(words.length)]).join('-')
    const hash = await verifier(meetingId, code)
    const updated = await sql`
      UPDATE participants SET recovery_code_verifier = ${hash}
      WHERE meeting_id = ${meetingId} AND id = ${participantId}
      AND NOT EXISTS (SELECT FROM participants WHERE meeting_id = ${meetingId} AND recovery_code_verifier = ${hash})
      RETURNING id`
    if (updated.length) return code
  }
}

const vocabulary = new Set(words)

export async function recoverSession(sql: TransactionSql, meetingId: string, token: string, input: string, now: number) {
  // A shared, durable budget also applies when callers discard cookies or change IP.
  const start = new Date(now)
  const cutoff = new Date(now - 10 * 60_000)
  const blocked = await sql`
    SELECT FROM recovery_attempts
    WHERE meeting_id = ${meetingId} AND window_start > ${cutoff} AND attempts >= 30`
  if (blocked.length) return 'Too many recovery attempts. Try again in 10 minutes.'

  async function recordFailure() {
    await sql`
      INSERT INTO recovery_attempts (meeting_id, window_start, attempts) VALUES (${meetingId}, ${start}, 1)
      ON CONFLICT (meeting_id) DO UPDATE SET
        window_start = CASE WHEN recovery_attempts.window_start <= ${cutoff} THEN ${start} ELSE recovery_attempts.window_start END,
        attempts = CASE WHEN recovery_attempts.window_start <= ${cutoff} THEN 1 ELSE recovery_attempts.attempts + 1 END`
    return 'That recovery code does not match this meeting.'
  }
  if (typeof input !== 'string' || input.length > 128) return recordFailure()
  const parts = input.trim().toLowerCase().split('-')
  if (parts.length !== 4 || !parts.every(word => vocabulary.has(word))) return recordFailure()
  const hash = await verifier(meetingId, parts.join('-'))
  const sessions = await sql`
    INSERT INTO participant_sessions (meeting_id, participant_id, token_hash)
    SELECT meeting_id, id, ${sessionKey(token)} FROM participants
    WHERE meeting_id = ${meetingId} AND recovery_code_verifier = ${hash}
    RETURNING participant_id`
  if (!sessions.length) return recordFailure()
  return undefined
}
