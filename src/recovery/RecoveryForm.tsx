import { useState } from 'react'
import { recoverAccess } from '../routes/meeting/-feature/operations'
import type { Entry } from '../routes/meeting/-feature/meeting'

export function RecoveryForm({ code, onEntry }: { code: string; onEntry: (entry: Entry) => void }) {
  const [credential, setCredential] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return <form className="meeting-form" onSubmit={async event => {
    event.preventDefault()
    if (busy || !credential.trim()) return
    setBusy(true)
    setError('')
    try {
      const result = await recoverAccess({ data: { code, credential } })
      if (result.error) setError(result.error)
      else onEntry(result.entry)
    } catch { setError('Could not recover your session. Try again.') }
    finally { setBusy(false) }
  }}>
    <label>Already registered? Enter your recovery code
      <input required maxLength={128} autoCapitalize="none" autoComplete="off" spellCheck={false}
        placeholder="word-word-word-word" value={credential} onChange={event => setCredential(event.target.value)} />
    </label>
    <button className="meeting-action" disabled={busy || !credential.trim()}>{busy ? 'Recovering…' : 'Recover access'}</button>
    {error && <p className="meeting-error" role="alert">{error}</p>}
  </form>
}
