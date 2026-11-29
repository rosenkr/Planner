import { formatTime } from '../../availability/-editor/intervals'
import type { Entry } from './meeting'
import type { Recommendation } from './recommendations'

const calendarDate = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
})

function RecommendedSlot({ slot }: { slot: Recommendation }) {
  return <div className="recommended-slot">
    <time dateTime={slot.day}>{calendarDate.format(new Date(slot.day + 'T00:00:00Z'))}</time>
    <strong className="slot-time">{formatTime(slot.start)}–{formatTime(slot.end)}</strong>
    <span>{slot.end - slot.start} minutes · <strong>{slot.attendance} can attend</strong></span>
  </div>
}

export function Results({ entry }: { entry: Extract<Entry, { state: 'closed' }> }) {
  const { meeting, result } = entry
  return <section className="meeting-page meeting-results">
    <header>
      <p className="result-status">Final results</p>
      <h1>{meeting.name}</h1>
      <p>{result.responses} of {meeting.capacity} participants responded.</p>
      {result.responses > 0 && result.responses < meeting.capacity &&
        <p className="result-note">Results are based only on submitted availability.</p>}
      <p className="result-note">Meeting time zone · {meeting.timeZone}</p>
    </header>
    {result.responses < 2 ? <section>
      <h2>{result.responses === 0 ? 'No submissions' : 'Too few responses'}</h2>
      <p>{result.responses === 0
        ? 'Nobody submitted availability, so there is no data to recommend a meeting time.'
        : 'At least two responses are needed for a viable meeting.'}</p>
    </section> : <>
      <section>
        <h2>Best time for {meeting.maxMinutes} minutes</h2>
        {result.main ? <RecommendedSlot slot={result.main} /> : <>
          <p className="result-unavailable">Not possible</p>
          <p className="result-note">{result.alternatives.length
            ? `No two respondents share a ${meeting.maxMinutes}-minute window.`
            : `No two respondents share a window of at least ${meeting.minMinutes} minutes.`}</p>
        </>}
      </section>
      {result.alternatives.length > 0 && <section>
        <h2>Shorter options</h2>
        <ol className="result-alternatives">{result.alternatives.map(slot =>
          <li key={slot.day + '-' + slot.start}><RecommendedSlot slot={slot} /></li>)}</ol>
      </section>}
    </>}
  </section>
}
