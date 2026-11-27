import Waterfall from './Waterfall.jsx'

const ORDER = ['seq', 'message_id', 'key', 'node_id', 'beam_id', 'mjd', 'dm', 'width', 'snr', 'label',
  'producer_id', 'timestamp_utc', 'schema_version', 'candidate_type', 'payload_mode',
  'payload_size_bytes', 'checksum_sha256', 'partition', 'offset']

export default function CandidateTab({ candidate }) {
  if (!candidate) return <main><p>No candidate selected.</p></main>
  const keys = ORDER.filter(k => k in candidate).concat(Object.keys(candidate).filter(k => !ORDER.includes(k)))
  return (
    <main className="candidate">
      <section>
        <h2>Candidate {candidate.seq}</h2>
        <dl>
          {keys.map(k => (
            <div key={k}><dt>{k}</dt><dd>{String(candidate[k])}</dd></div>
          ))}
        </dl>
      </section>
      <section>
        <h2>Waterfall</h2>
        <Waterfall key={candidate.message_id} candidate={candidate} />
      </section>
    </main>
  )
}
