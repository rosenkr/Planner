import { database } from './client.server.ts'

export async function deleteExpiredMeetings() {
  // Foreign keys cascade through participants, sessions, recovery attempts and availability.
  // Require the durable invite marker before erasing the last copy of the code.
  const deleted = await database()`
    DELETE FROM meetings m USING issued_invites i
    WHERE m.expires_at <= CURRENT_TIMESTAMP
      AND i.code_hash = sha256(convert_to(m.invite_code, 'UTF8'))`
  return deleted.count
}
