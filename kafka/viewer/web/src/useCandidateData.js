import { useEffect, useState } from 'react'

async function fetchOr(url, message, read) {
  const r = await fetch(url)
  if (!r.ok) throw new Error(message)
  return read(r)
}

// The filterbank header and the candidate's payload, for the waterfall and the bow tie.
// error explains what is missing in words a user can act on.
export function useCandidateData(candidate) {
  const [header, setHeader] = useState(null)
  const [headerError, setHeaderError] = useState(null)
  const [payload, setPayload] = useState(null)
  const [payloadError, setPayloadError] = useState(null)

  useEffect(() => {
    fetchOr('/api/filterbank',
      'Start the viewer with --filterbank <the input .fil file> to see waterfalls and bow ties.',
      r => r.json())
      .then(setHeader, e => setHeaderError(e.message))
  }, [])

  useEffect(() => {
    setPayload(null)
    setPayloadError(null)
    if (candidate.payload_mode !== 'inline') {
      setPayloadError('This candidate\'s payload is not inline (claim check), so there is nothing to draw.')
      return
    }
    fetchOr(`/api/candidates/${encodeURIComponent(candidate.message_id)}/payload`,
      'Payload no longer held: the viewer keeps only the most recent candidates\' payloads.',
      r => r.arrayBuffer())
      .then(setPayload, e => setPayloadError(e.message))
  }, [candidate.message_id, candidate.payload_mode])

  return { header, payload, error: headerError || payloadError }
}
