import { useState } from 'react'
import { renewRecoveryCode } from '../routes/meeting/-feature/operations'

export function RecoveryCode({ initialCode, meetingCode }: { initialCode?: string; meetingCode: string }) {
  const [code, setCode] = useState(initialCode)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  return <section className="my-4" aria-label="Your recovery code">
    {code ? <>
      <p>Save your recovery code to access your availability from another device.</p>
      <div className="meeting-share">
        <code>{code}</code>
        <button type="button" onClick={async () => {
          try { await navigator.clipboard.writeText(code); setNotice('Code copied.') }
          catch { setNotice('Select the four words and copy them manually.') }
        }}>Copy recovery code</button>
      </div>
    </> : <details>
      <summary>Need a recovery code?</summary>
      <p>Generate a code to access your availability from another device. This replaces any previous code.</p>
      <button type="button" className="meeting-action" disabled={busy} onClick={async () => {
        setBusy(true)
        try {
          const next = await renewRecoveryCode({ data: meetingCode })
          if (next) { setCode(next); setNotice('') }
          else setNotice('Reopen the meeting to check your access.')
        } catch { setNotice('Could not generate a recovery code. Try again.') }
        finally { setBusy(false) }
      }}>Generate recovery code</button>
    </details>}
    <span role="status">{notice}</span>
  </section>
}
