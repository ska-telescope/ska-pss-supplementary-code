import EventCurve from './EventCurve.jsx'
import Waterfall from './Waterfall.jsx'
import { withUnit } from './lib/units.js'

const ORDER = ['seq', 'message_id', 'key', 'node_id', 'beam_id', 'mjd', 'dm', 'width', 'snr', 'label',
  'producer_id', 'timestamp_utc', 'schema_version', 'candidate_type', 'payload_mode',
  'payload_size_bytes', 'checksum_sha256', 'partition', 'offset']

export default function CandidateTab({ candidate, candidates, onSelect }) {
  if (!candidate) return <main><p>No candidate selected.</p></main>
  const keys = ORDER.filter(k => k in candidate).concat(Object.keys(candidate).filter(k => !ORDER.includes(k)))
  return (
    <main className="candidate">
      <section>
        <h2>Candidate {candidate.seq}</h2>
        <dl>
          {keys.map(k => (
            <div key={k}><dt>{withUnit(k)}</dt><dd>{String(candidate[k])}</dd></div>
          ))}
        </dl>
      </section>
      <section>
        <h2>Waterfall</h2>
        <Waterfall key={candidate.message_id} candidate={candidate} />
        <h2>S/N against DM for this event</h2>
        <EventCurve candidate={candidate} candidates={candidates} onSelect={onSelect} />
      </section>
    </main>
  )
}
