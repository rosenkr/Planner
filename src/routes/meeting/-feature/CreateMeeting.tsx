import { flushSync } from 'react-dom'
import { RecoveryCode } from '../../../recovery/RecoveryCode'
import { Temporal } from '@js-temporal/polyfill'
import { useEffect, useId, useRef, useState, type ChangeEvent, type InputHTMLAttributes, type ReactNode, type RefObject } from 'react'
import { incompleteDateError, meetingDateError, meetingFieldErrors, type MeetingFieldErrors, type MeetingInput } from './meeting'
import { firstMeetingInstant, deadlineLimits, formatDeadline, quarterHour, responseWindow } from './deadline'
import { DAY, STEP, formatTime } from '../../availability/-editor/intervals'
import { generateLink } from './operations'
import { ShareLink } from './ShareLink'
import { suggestMeetingName } from './meetingNames'
import './meeting.css'

const initial = {
  name: '', firstDate: '', lastDate: '', preferredMinutes: '60', capacity: '',
}

const startMinutes = Array.from({ length: DAY / STEP }, (_, index) => index * STEP)

function formatDateEntry(text: string) {
  const digits = text.replace(/\D/g, '')
  const year = digits.slice(0, 4)
  const month = digits.slice(4, 6)
  const day = digits.slice(6, 8)
  if (year.length < 4) return year
  if (month.length < 2) return `${year}-${month}`
  return `${year}-${month}-${day}`
}

function NumberStepper({ inputRef, label }: { inputRef: RefObject<HTMLInputElement | null>, label: string }) {
  const timer = useRef<number | undefined>(undefined)
  const repeated = useRef(false)

  function stopRepeat() {
    window.clearTimeout(timer.current)
  }
  useEffect(() => stopRepeat, [])

  function step(direction: 'Increase' | 'Decrease') {
    const input = inputRef.current
    if (!input || input.matches(':disabled')) return
    const previous = input.value
    if (direction === 'Increase') input.stepUp()
    else input.stepDown()
    if (input.value !== previous) input.dispatchEvent(new Event('input', { bubbles: true }))
  }

  return <div className="meeting-number-stepper">
    {(['Increase', 'Decrease'] as const).map(direction => (
      <button key={direction} type="button" aria-label={`${direction} ${label}`} tabIndex={-1}
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0) return
          event.preventDefault()
          inputRef.current?.focus()
          stopRepeat()
          repeated.current = false
          function repeat() {
            step(direction)
            repeated.current = true
            timer.current = window.setTimeout(repeat, 100)
          }
          timer.current = window.setTimeout(repeat, 400)
        }}
        onPointerUp={stopRepeat} onPointerLeave={stopRepeat} onPointerCancel={stopRepeat}
        onClick={event => { if (!repeated.current || event.detail === 0) step(direction) }}>
        <span aria-hidden="true" />
      </button>
    ))}
  </div>
}

function MeetingField({ label, error, value, action, submitAttempted, ...inputProps }: InputHTMLAttributes<HTMLInputElement> & {
  label: string
  error?: string
  submitAttempted: boolean
  action?: ReactNode
  value: string
}) {
  const id = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [touched, setTouched] = useState(false)
  const message = (submitAttempted || touched || value) && error
  const input = <input {...inputProps} id={id} ref={inputRef} required value={value} onBlur={() => setTouched(true)}
    aria-invalid={Boolean(message)} aria-describedby={message ? id + '-error' : undefined} />
  return (
    <div>
      {inputProps.type === 'number' ? <>
        <label htmlFor={id}>{label}</label>
        <div className="meeting-number-field">
          {input}
          <NumberStepper inputRef={inputRef} label={label} />
        </div>
      </> : <div className={action ? 'meeting-field-with-action' : undefined}>
        <label>{label}{input}</label>
        {action}
      </div>}
      {message && <p className="meeting-error" id={id + '-error'} role="status">{message}</p>}
    </div>
  )
}

function MeetingDateField({ label, value, min, max, dateError, submitAttempted, onChange }: {
  label: string
  value: string
  min?: string
  max?: string
  submitAttempted: boolean
  dateError?: string
  onChange: (value: string) => void
}) {
  const errorId = useId()
  const textInput = useRef<HTMLInputElement>(null)
  const [showIncomplete, setShowIncomplete] = useState(false)
  const message = dateError === incompleteDateError && !showIncomplete && !submitAttempted ? undefined : dateError
  useEffect(() => { textInput.current?.setCustomValidity(dateError ?? '') }, [dateError])

  function handleTextChange(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget
    const raw = input.value
    const caret = input.selectionStart ?? raw.length
    const inputType = (event.nativeEvent as InputEvent).inputType
    let formatted = formatDateEntry(raw)
    if (inputType?.startsWith('delete')) formatted = formatted.replace(/-$/, '')

    if (formatted !== raw) {
      // Map the caret by the digits to its left so edits in the middle stay in place.
      let position = formatDateEntry(raw.slice(0, caret)).length
      if (inputType === 'deleteContentBackward' && formatted[position - 1] === '-') position--
      input.value = formatted
      input.setSelectionRange(position, position)
    }
    onChange(formatted)
  }

  return (
    <div onFocus={() => setShowIncomplete(false)} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setShowIncomplete(true)
    }}>
      <div className="meeting-date">
        <label>{label}
          <input ref={textInput} type="text" inputMode="numeric" maxLength={10} required placeholder="yyyy-mm-dd"
            aria-invalid={Boolean(message)} aria-describedby={message ? errorId : undefined}
            pattern="[0-9]{4}-[0-9]{2}-[0-9]{2}" value={value} onChange={handleTextChange} />
        </label>
        <span className="meeting-date-picker">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
            <rect x="3.5" y="5" width="17" height="16" rx="2" />
            <path d="M7.5 3v4m9-4v4m-13 3.5h17" />
          </svg>
          <input type="date" aria-label={`${label} calendar`} min={min} max={max}
            aria-describedby={message ? errorId : undefined}
            value={meetingDateError(value, new Date().getFullYear()) ? '' : value} onChange={event => onChange(event.target.value)} />
        </span>
      </div>
      {message && <p className="meeting-error" id={errorId} role="status">{message}</p>}
    </div>
  )
}

export function CreateMeeting() {
  const [form, setForm] = useState(initial)
  const [customMinimum, setCustomMinimum] = useState<string>()
  const minimumBeforeTyping = useRef<string>(undefined)
  const minimum = customMinimum ?? form.preferredMinutes
  const [includeCreator, setIncludeCreator] = useState(false)
  const [creatorName, setCreatorName] = useState('')
  const [zone, setZone] = useState<string>()
  const [firstStartMinute, setFirstStartMinute] = useState(0)
  const [chosenDeadline, setChosenDeadline] = useState<number>()
  const clockOffset = useRef(0)
  const [now, setNow] = useState(Date.now)
  const [code, setCode] = useState('')
  const [recoveryCode, setRecoveryCode] = useState<string>()
  const [error, setError] = useState('')
  const [serverErrors, setServerErrors] = useState<MeetingFieldErrors>({})
  const [busy, setBusy] = useState(false)
  const [submitAttempted, setSubmitAttempted] = useState(false)
  const sending = useRef(false)
  useEffect(() => {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
    setZone(timeZone || '')
    const tomorrow = Temporal.Now.plainDateISO(timeZone).add({ days: 1 })
    const openedAt = Date.now()
    const firstMinute = startMinutes.find(minute => {
      const start = firstMeetingInstant(tomorrow.toString(), minute, timeZone)
      return start !== undefined && deadlineLimits(start, openedAt).defaultValue !== undefined
    })
    setFirstStartMinute(firstMinute ?? 0)
    setForm(current => current.firstDate || current.lastDate ? current : {
      ...current, firstDate: tomorrow.toString(), lastDate: tomorrow.add({ days: 1 }).toString(),
    })
  }, [])
  useEffect(() => {
    if (code) return
    const timer = window.setInterval(() => setNow(Date.now() + clockOffset.current), 1000)
    return () => window.clearInterval(timer)
  }, [code])

  const start = firstMeetingInstant(form.firstDate, firstStartMinute, zone ?? '')
  const limits = start === undefined ? undefined : deadlineLimits(start, now)
  const needsConfirmation = limits?.defaultValue !== undefined && chosenDeadline !== undefined && chosenDeadline < limits.earliest
  const deadline = needsConfirmation ? limits.earliest : chosenDeadline ?? limits?.defaultValue
  const input: MeetingInput = {
    name: form.name, firstDate: form.firstDate, lastDate: form.lastDate,
    timeZone: zone ?? '', minMinutes: Number(minimum),
    maxMinutes: Number(form.preferredMinutes), capacity: Number(form.capacity),
    ...(includeCreator && { creatorParticipantName: creatorName }),
    firstStartMinute, responseDeadline: deadline ?? 0,
  }
  const earliest = zone ? new Intl.DateTimeFormat('sv-SE', { timeZone: zone }).format(now) : undefined
  const errors = { ...meetingFieldErrors(input, now), ...serverErrors }
  const voting = deadline !== undefined ? responseWindow(deadline - now) : undefined
  const review = start !== undefined && deadline !== undefined ? responseWindow(start - deadline) : undefined
  const ready = Object.keys(errors).length === 0
  function clearFormResult() {
    setCode('')
    setError('')
    setServerErrors({})
  }

  function update(field: keyof typeof form, value: string) {
    setForm(current => ({ ...current, [field]: value }))
  }

  function updatePreferred(event: ChangeEvent<HTMLInputElement>) {
    const { value, validity } = event.currentTarget
    // Keep an explicit minimum across partial entries such as the "15" in "150".
    const continuingNumber = (event.nativeEvent as InputEvent).inputType === 'insertText' &&
      value.startsWith(form.preferredMinutes)
    if (!continuingNumber) minimumBeforeTyping.current = customMinimum
    const previousMinimum = minimumBeforeTyping.current ?? customMinimum
    if (previousMinimum !== undefined) {
      setCustomMinimum(validity.valid && Number(previousMinimum) > Number(value) ? value : previousMinimum)
    }
    update('preferredMinutes', value)
  }

  function updateFirstDate(value: string) {
    setChosenDeadline(undefined)
    const validStart = !meetingDateError(value, new Date().getFullYear()) && (!earliest || value >= earliest)
    setForm(current => ({
      ...current, firstDate: value, lastDate: validStart && current.firstDate !== value ? value : current.lastDate,
    }))
  }

  return (
    <section className="meeting-page">
      <h1>Plan a meeting with your team</h1>
      <form className="meeting-form" noValidate onChange={clearFormResult} onSubmit={async event => {
        event.preventDefault()
        if (code || sending.current) return
        if (!ready) {
          flushSync(() => setSubmitAttempted(true))
          event.currentTarget.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
          return
        }
        sending.current = true
        setBusy(true)
        setError('')
        try {
          const result = await generateLink({ data: input })
          if ('errors' in result) {
            clockOffset.current = result.now - Date.now()
            setNow(result.now)
            setChosenDeadline(input.responseDeadline)
            const { responseDeadline, firstStartMinute, ...otherErrors } = result.errors
            // Timing errors are recalculated from the server clock as the form stays open.
            setServerErrors(otherErrors)
          } else {
            setChosenDeadline(input.responseDeadline)
            setCode(result.code)
            setRecoveryCode(result.recoveryCode)
          }
        }
        catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not generate the link. Try again.') }
        finally { sending.current = false; setBusy(false) }
      }}>
        <fieldset disabled={busy}>
          <MeetingField submitAttempted={submitAttempted} label="Meeting name" error={errors.name} value={form.name} onChange={e => update('name', e.target.value)}
            action={<button type="button" aria-label="Random meeting name" onClick={() => {
              update('name', suggestMeetingName(form.name))
              clearFormResult()
            }}>Random</button>} />
          <div className="meeting-pair">
            <MeetingDateField submitAttempted={submitAttempted} label="No earlier than" min={earliest} dateError={errors.firstDate} value={form.firstDate} onChange={updateFirstDate} />
            <MeetingDateField submitAttempted={submitAttempted} label="No later than" min={errors.firstDate ? earliest : form.firstDate} dateError={errors.lastDate} value={form.lastDate} onChange={value => update('lastDate', value)} />
          </div>
          <div>
            <p className="meeting-note">Meeting time zone · {zone ?? 'Detecting…'}</p>
            {zone !== undefined && errors.timeZone && <p className="meeting-error" role="status">{errors.timeZone}</p>}
          </div>
          <div>
            <label>First possible meeting time
              <select value={firstStartMinute} aria-invalid={Boolean(errors.firstStartMinute)} aria-describedby={errors.firstStartMinute ? 'first-start-error' : undefined}
                onChange={event => { setFirstStartMinute(Number(event.target.value)); setChosenDeadline(undefined) }}>
                {startMinutes.map(minute => <option key={minute} value={minute}>{formatTime(minute)}</option>)}
              </select>
            </label>
            {errors.firstStartMinute && <p id="first-start-error" className="meeting-error" role="status">{errors.firstStartMinute}</p>}
          </div>
          {zone && limits?.defaultValue !== undefined && deadline !== undefined && voting && review &&
            <div role="group" aria-labelledby="deadline-label">
              <p id="deadline-label">Voting deadline · {formatDeadline(deadline, zone)}</p>
              {limits.earliest < limits.latest && <input type="range" aria-label="Voting deadline"
                aria-valuetext={formatDeadline(deadline, zone)} min={0} max={(limits.latest - limits.earliest) / quarterHour}
                step={1} value={(deadline - limits.earliest) / quarterHour}
                onChange={event => setChosenDeadline(limits.earliest + Number(event.target.value) * quarterHour)} />}
              <p className="response-window" data-color={voting.color}>Voting closes in {voting.text}</p>
              <p className="response-window" data-color={review.color}>At least {review.text} to check results before the earliest meeting</p>
              {needsConfirmation && <p className="meeting-error" role="status">Your previous deadline is too early. Confirm the new deadline to generate the link.</p>}
            </div>}
          <div className="meeting-pair">
            <MeetingField submitAttempted={submitAttempted} label="Preferred meeting duration (minutes)" type="number" min={STEP} max={DAY} step={STEP}
              error={errors.maxMinutes} value={form.preferredMinutes} onFocus={() => { minimumBeforeTyping.current = customMinimum }}
              onChange={updatePreferred} />
            <MeetingField submitAttempted={submitAttempted} label="Minimum meeting duration (minutes)" type="number" min={STEP} max={errors.maxMinutes ? DAY : input.maxMinutes}
              step={STEP} error={errors.minMinutes} value={minimum} onChange={e => setCustomMinimum(e.target.value)} />
          </div>
          <div className="meeting-participants">
            <MeetingField submitAttempted={submitAttempted} label="Total participants" type="number" min={2} step={1} error={errors.capacity}
              value={form.capacity} onChange={e => update('capacity', e.target.value)} />
            <label className="meeting-checkbox">
              <input type="checkbox" checked={includeCreator} onChange={e => setIncludeCreator(e.target.checked)} />
              Include me as a participant
            </label>
            {includeCreator && <MeetingField submitAttempted={submitAttempted} label="Your name" autoComplete="given-name" error={errors.creatorParticipantName}
              value={creatorName} onChange={e => setCreatorName(e.target.value)} />}
          </div>
        </fieldset>
        <div className="meeting-link-row">
          <button className="meeting-action" data-incomplete={!ready} disabled={busy || Boolean(code)}>{busy ? 'Generating…' : needsConfirmation ? 'Confirm deadline and generate link' : 'Generate link'}</button>
          {code && <ShareLink code={code} />}
        </div>
        {code && <p role="status">{includeCreator ? 'You’re registered. Share this link so others can join.' : 'Share this link so participants can join.'}</p>}
        {error && <p className="meeting-error" role="alert">{error}</p>}
      </form>
      {code && recoveryCode && <RecoveryCode key={code} meetingCode={code} initialCode={recoveryCode} />}
    </section>
  )
}
