// placeholder, filled in by the candidate tab task
export default function CandidateTab({ candidate }) {
  return <main>{candidate ? candidate.message_id : 'No candidate selected.'}</main>
}
